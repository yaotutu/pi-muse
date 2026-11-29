import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { serve } from "@hono/node-server";
import { parseLiveOptions } from "./options.js";
import { jobsResponse } from "../../src/modules/jobs/http/schemas.js";
import { scheduleTool } from "../../src/modules/jobs/agent/schedule.js";

const execute = async (options: { configPath: string }) => {
  const { createService } = await import("../support/test-service.js");
  const { createConfig } = await import("../../src/config/load-config.js");
  const { createLiveModel } = await import("../support/live-model.js");
  const { createTestClient } = await import("../support/http-client.js");

  const raw = JSON.parse(await readFile(options.configPath, "utf8")) as { model?: unknown };
  const model = createConfig({ model: raw.model });
  if (!model.configured || !model.baseUrl || !model.modelId) throw new Error("Model configuration is required");

  let service: Awaited<ReturnType<typeof createService>> | undefined;
  let http: ReturnType<typeof serve> | undefined;
  let proxy: Awaited<ReturnType<typeof createLiveModel>> | undefined;
  let root: string | undefined;
  let failure: unknown;
  type ToolArguments = {
    action?: string;
    prompt?: string;
    jobId?: string;
  };

  try {
    root = await mkdtemp(join(tmpdir(), "pi-muse-agent-tool-scope-"));
    const dataDir = join(root, "data");
    const accessKey = randomUUID();
    await mkdir(dataDir, { mode: 0o700 });
    proxy = await createLiveModel({ baseUrl: model.baseUrl, apiKey: model.apiKey });

    const config = createConfig({
      server: { host: "127.0.0.1", accessKey },
      model: {
        baseUrl: proxy.baseUrl,
        id: model.modelId,
        apiKey: "proxy-placeholder",
        contextWindow: model.contextWindow,
        maxTokens: model.maxTokens,
      },
      runtime: {
        dataDir,
        runTimeoutMs: 180_000,
        schedulerIntervalMs: 3_600_000,
      },
      tools: { presentation: { default: "summary" } },
    });

    service = await createService(config);
    http = serve({ fetch: service.app.fetch, hostname: "127.0.0.1", port: 0 });
    if (!http.listening) await once(http, "listening");
    const address = http.address();
    assert.ok(address && typeof address !== "string");
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const login = await fetch(baseUrl + "/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accessKey }),
    });
    assert.equal(login.status, 200);
    const token = ((await login.json()) as { token: string }).token;
    const client = createTestClient(() => baseUrl, token, 240_000);

    const agentA = (await client.createSession("live-agent-tool-a", ["cron"])).id;
    const agentB = (await client.createSession("live-agent-tool-b")).id;
    await client.json("/api/assistant/instructions", { instructions: "Agent tool scope live test." }, "PUT");

    // B 的敏感标题与任务内容只在服务端状态和 REST 聚合中存在，不进入任何模型提示。
    const bJobPrompt = "LIVE_SCOPE_B_JOB_SECRET_CONTENT";
    const bJob = await service.jobs.add(bJobPrompt, true, "12:34", agentB);
    const runOneTool = async (label: string, prompt: string, expected: { name: string; action: string }) => {
      const baseline = proxy!.traces.length;
      const run = await client.startRun(prompt, agentA);
      const events = await run.done;
      assert.equal(events.at(-1)?.type, "RUN_FINISHED", `${label} run must finish`);

      const rows = proxy!.traces.slice(baseline);
      assert.ok(rows.length > 0, `${label} must call the real model`);
      for (const row of rows) {
        assert.ok(!row.toolNames.includes("goal") && !row.toolNames.includes("monitor"));
      }
      const calls = rows.flatMap((row) => row.calls);
      assert.equal(calls.length, 1, `${label} must make exactly one tool call`);
      assert.equal(calls[0]?.name, expected.name, `${label} used the wrong tool`);
      const args = JSON.parse(calls[0]!.arguments) as ToolArguments;
      assert.equal(args.action, expected.action, `${label} used the wrong action`);
      return {
        args,
        rawToolResults: rows.flatMap((row) => row.toolResults).join("\n"),
      };
    };

    // 创建仍闭包到当前 A 智能体，并返回可直接控制的完整 ID。
    const aJobPrompt = "LIVE_SCOPE_A_JOB_CONTENT";
    const createdJob = await runOneTool(
      "schedule-create-a",
      `系统测试。请只调用一次 schedule 工具：action="create"，prompt="${aJobPrompt}"，daily=true，at="11:11"。不要调用其它工具，不要重试。`,
      { name: "schedule", action: "create" },
    );
    assert.equal(createdJob.args.prompt, aJobPrompt);
    const aJob = (await service.jobs.list()).find((job) => job.originSessionId === agentA && job.prompt === aJobPrompt);
    assert.ok(aJob);
    assert.match(createdJob.rawToolResults, new RegExp(`Scheduled \\(id ${aJob.id}\\)`));

    // 列表必须先于任何 B ID 出现在聊天上下文中，证明 B 内容不是靠提示隐藏。
    const scheduleList = await runOneTool(
      "schedule-list-a",
      `系统测试。请只调用一次 schedule 工具：action="list"，prompt="list"，at="list"。不要调用其它工具，不要重试。`,
      { name: "schedule", action: "list" },
    );
    assert.match(scheduleList.rawToolResults, new RegExp(`- ${aJob.id} daily 11:11.*${aJobPrompt}`));
    assert.ok(!scheduleList.rawToolResults.includes(bJob.id));
    assert.ok(!scheduleList.rawToolResults.includes(bJobPrompt));

    // 持有完整外智能体 ID 也不能通过列表隐藏以外的第二套入口控制。
    const beforeCrossCancel = await service.jobs.get(bJob.id);
    const crossCancel = await runOneTool(
      "schedule-cancel-b",
      `系统测试。请只调用一次 schedule 工具：action="cancel"，prompt="cancel"，at="cancel"，jobId="${bJob.id}"。不要调用其它工具，不要重试。`,
      { name: "schedule", action: "cancel" },
    );
    assert.equal(crossCancel.args.jobId, bJob.id);
    assert.ok(crossCancel.rawToolResults.includes("No such job."));
    const afterCrossCancel = await service.jobs.get(bJob.id);
    assert.equal(afterCrossCancel?.enabled, beforeCrossCancel?.enabled);
    assert.equal(afterCrossCancel?.controlState, beforeCrossCancel?.controlState);

    const ownCancel = await runOneTool(
      "schedule-cancel-a",
      `系统测试。请只调用一次 schedule 工具：action="cancel"，prompt="cancel"，at="cancel"，jobId="${aJob.id}"。不要调用其它工具，不要重试。`,
      { name: "schedule", action: "cancel" },
    );
    assert.equal(ownCancel.args.jobId, aJob.id);
    assert.ok(ownCancel.rawToolResults.includes("Cancelled."));
    assert.equal((await service.jobs.get(aJob.id))?.controlState, "cancelled");

    const scheduleMissing = await scheduleTool(service.jobs, agentA).execute(
      "direct-missing-job",
      { action: "cancel", prompt: "cancel", at: "cancel", jobId: "missing-job-id" },
      undefined,
      undefined,
      {} as never,
    );
    const scheduleMissingText = scheduleMissing.content[0]?.type === "text" ? scheduleMissing.content[0].text : "";
    assert.equal(scheduleMissingText, "No such job.");

    const globalJobs = jobsResponse.parse(await client.json("/api/jobs")).jobs;
    assert.ok(globalJobs.some((job) => job.id === aJob.id && job.originSessionId === agentA));
    assert.ok(globalJobs.some((job) => job.id === bJob.id && job.originSessionId === agentB));
    process.stdout.write(`[PASS] agent-tool-scope: modelRequests=${proxy.traces.length}, agents=2, jobs=2\n`);
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    const cleanup: Array<{ label: string; promise: Promise<unknown> }> = [];
    if (service) cleanup.push({ label: "service", promise: service.close() });
    if (http) {
      if ("closeAllConnections" in http) http.closeAllConnections();
      cleanup.push({
        label: "http",
        promise: new Promise<void>((resolve, reject) => http!.close((error) => error ? reject(error) : resolve())),
      });
    }
    if (proxy) cleanup.push({ label: "model proxy", promise: proxy.close() });
    const results = await Promise.allSettled(cleanup.map((item) => item.promise));
    if (root) await rm(root, { recursive: true, force: true });
    const failures = results
      .map((result, index) => result.status === "rejected"
        ? `${cleanup[index]!.label}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`
        : undefined)
      .filter((message): message is string => Boolean(message));
    if (failures.length) {
      const message = `Cleanup failed (${failures.join("; ")})`;
      if (failure === undefined) throw new Error(message);
      throw new Error(`${failure instanceof Error ? failure.message : String(failure)}; ${message}`);
    }
  }
};

const outcome = parseLiveOptions(process.argv.slice(2));
if (outcome.kind === "help") {
  console.log(outcome.help);
} else if (outcome.kind === "error") {
  console.error(outcome.message);
  process.exitCode = 1;
} else if (outcome.options.keepArtifacts) {
  console.error("--keep-artifacts is not supported by this focused live check");
  process.exitCode = 1;
} else {
  try {
    await execute(outcome.options);
  } catch (error) {
    console.error(`[FAIL] agent-tool-scope: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
