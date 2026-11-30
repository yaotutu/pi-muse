import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createDataLayout } from "../../src/storage/data-layout.js";
import { createService, enableBuiltinSkills } from "../support/test-service.js";
import { createHttpApp } from "../../src/http/app.js";
import { createConfig } from "../../src/config/load-config.js";
import { createFakeModel } from "../support/fake-model.js";

// tick 内含文件/会话的异步边界；推进假时钟后让 Promise 队列完整结算，避免依赖真实延时。
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
test("DataLayout describes the current paths without migrating legacy data", () => {
  const root = resolve(".personal-bot-test");
  const layout = createDataLayout(root);
  assert.equal(layout.workspaceDir, join(root, "workspace"));
  assert.equal(layout.assistantInstructionsFile, join(root, "workspace", "assistant", "AGENTS.md"));
  assert.equal(layout.soulFile, join(root, "workspace", "assistant", "SOUL.md"));
  assert.equal(layout.userFile, join(root, "workspace", "assistant", "USER.md"));
  assert.equal(layout.smsInstructionsFile, join(root, "workspace", "subagents", "sms", "AGENTS.md"));
  assert.equal(layout.sessionIndexFile, join(root, "sessions", "index.json"));
  assert.equal(layout.mainDatabaseFile, join(root, "state", "main.sqlite"));
  assert.equal(layout.skillsDir, join(root, "assets", "skills"));
  assert.equal(layout.piAuthFile, join(root, "runtime", "auth", "pi.json"));
});

test("HTTP construction does not own or implicitly restart the scheduler", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "personal-bot-http-boundary-"));
  const service = await createService(createConfig({ runtime: { dataDir } }));
  t.after(async () => {
    try { await service.close(); }
    finally { await rm(dataDir, { recursive: true, force: true }); }
  });
  // 两个调度器都要在 mock timers 激活前真实关闭；否则 close 时的
  // clearInterval 被 mock 拦截，真实 interval 泄漏挂起进程。
  await service.scheduler.close();
  t.mock.timers.enable({ apis: ["setInterval"] });
  const scans = t.mock.method(service.jobs, "dispatchDue");
  const app = await createHttpApp(service);
  t.mock.timers.tick(60_000);
  await flush();
  assert.equal(scans.mock.callCount(), 0);
  const response = await app.request("/api/health");
  assert.equal(response.status, 200);
});

test("HTTP and pi tools use the same composed stores; conversation exposes no stores", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "personal-bot-composition-"));
  const model = await createFakeModel();
  const service = await createService(createConfig({
    model: { baseUrl: model.baseUrl, id: "test-model" },
    runtime: { dataDir },
  }));
  t.after(async () => {
    try { await service.close(); }
    finally {
      try { await model.close(); }
      finally { await rm(dataDir, { recursive: true, force: true }); }
    }
  });
  await enableBuiltinSkills(service, ["memory", "cron"]);
  const main = await service.conversationHub.forSession("main");
  assert.equal("memory" in main, false);
  assert.equal("jobs" in main, false);
  const memoryWrites = t.mock.method(service.memory, "add");
  const jobWrites = t.mock.method(service.jobs, "add");
  const headers = {
    Authorization: `Bearer ${service.auth.login()}`,
    "Content-Type": "application/json",
  };
  assert.equal((await service.app.request("/api/memories", {
    method: "POST", headers, body: JSON.stringify({ text: "UI memory" }),
  })).status, 200);
  assert.equal(memoryWrites.mock.callCount(), 1);
  const run = async (content: string, id: string) => main.run({
    sessionId: "main", runId: id,
    expectedRevision: (await main.snapshot()).revision, message: { id, content },
  }, () => {});
  await run("记住我喜欢喝茶", "memory-turn");
  assert.equal(memoryWrites.mock.callCount(), 2, "pi tool must share the UI writer");
  await run("提醒我喝茶", "schedule-turn");
  assert.equal(jobWrites.mock.callCount(), 1);
  const snapshot = await (await service.app.request("/api/identity", { headers })).json();
  assert.equal(Object.hasOwn(snapshot, "memories"), false);
  const memoriesRes = await (await service.app.request("/api/memories", { headers })).json();
  assert.equal(memoriesRes.memories.length, 2);
  const jobsRes = await (await service.app.request("/api/jobs", { headers })).json();
  assert.equal(jobsRes.jobs[0].id, (await service.jobs.list())[0].id);
  const closed = service.close();
  assert.equal(service.close(), closed);
  await closed;
});

test("service close cancels a running scheduled pi turn before draining its status write", {
  timeout: 10_000,
}, async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "personal-bot-close-"));
  const model = await createFakeModel();
  const service = await createService(createConfig({
    model: { baseUrl: model.baseUrl, id: "test-model" },
    runtime: { dataDir, schedulerIntervalMs: 10 },
  }));
  let providerClosed = false;
  const closeProvider = async () => {
    if (providerClosed) return;
    providerClosed = true;
    await model.close();
  };
  // 若关闭顺序退化成“先等 trigger”，先断开测试 provider 作兜底，避免回归使测试进程挂住。
  t.after(async () => {
    try { await closeProvider(); await service.close(); }
    finally { await rm(dataDir, { recursive: true, force: true }); }
  });
  const main = await service.conversationHub.forSession("main");
  const job = await service.jobs.add("freeze", false, new Date(0).toISOString(), "main");
  const waitFor = async (predicate: () => boolean) => {
    for (let i = 0; i < 200; i++) {
      if (predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail("Condition timed out");
  };
  await waitFor(() => model.requests.length > 0);
  assert.equal(main.isRunning(), false);
  assert.equal(service.scheduledRuns.latestForJob(job.id)?.status, "running");
  let closed = false;
  const closing = service.close().then(() => { closed = true; });
  await waitFor(() => closed);
  await closing;
  assert.equal(main.isRunning(), false);
  const archReader = new (await import("node:sqlite")).DatabaseSync(join(dataDir, "state", "main.sqlite"), { readOnly: true });
  try {
    const row = archReader.prepare("SELECT state FROM scheduled_runs WHERE job_id = ?").get(job.id) as { state: string } | undefined;
    assert.equal(row?.state, "cancelled");
  } finally {
    archReader.close();
  }
});
