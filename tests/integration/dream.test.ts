import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createService } from "../support/test-service.js";
import { createConfig } from "../../src/config/load-config.js";
import { dreamOverviewResponse } from "../../src/modules/dream/http/schemas.js";
import { memoryItem, memoriesResponse } from "../../src/modules/memory/http/schemas.js";
import { createFakeModel } from "../support/fake-model.js";

const createFixture = async (t: TestContext) => {
  const model = await createFakeModel();
  const dataDir = await mkdtemp(join(tmpdir(), "personal-bot-dream-int-"));
  let service: Awaited<ReturnType<typeof createService>> | undefined;
  t.after(async () => {
    try {
      await service?.close();
    } finally {
      await model.close();
      await rm(dataDir, { recursive: true, force: true });
    }
  });
  service = await createService(
    createConfig({
      schemaVersion: 1,
      server: {},
      model: { baseUrl: model.baseUrl, id: "test-model", apiKey: "k" },
      runtime: {
        dataDir,
        runTimeoutMs: 5000,
        schedulerIntervalMs: 60000,
      },
    }),
  );
  const token = service.auth.login()!;
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  const json = async (path: string, method = "GET", body?: unknown) => {
    const res = await service!.app.request(path, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, body: await res.json() };
  };
  const chat = async (sessionId: string, content: string, runId: string) => {
    const hist = await json(`/api/conversation?sessionId=${encodeURIComponent(sessionId)}`);
    const revision = (hist.body as { revision: string }).revision;
    const res = await service!.app.request("/api/conversation/run", {
      method: "POST",
      headers,
      body: JSON.stringify({
        sessionId: sessionId,
        runId,
        expectedRevision: revision,
        message: { id: `u-${runId}`, content },
      }),
    });
    assert.equal(res.status, 200);
    await res.text();
  };
  return { model, dataDir, service, json, chat };
};

test("Dream integration: main agent consolidates USER/SOUL/MEMORY, advances cursor and skips empty follow-ups", async (t) => {
  const { json, chat, model } = await createFixture(t);

  // 1. 独立记忆查询 GET /api/agent/memories 与参数校验。
  const emptyList = await json("/api/memories");
  assert.equal(emptyList.status, 200);
  assert.deepEqual(memoriesResponse.parse(emptyList.body), { memories: [] });
  assert.equal((await json("/api/memories?extra=1")).status, 400);
  assert.equal((await json("/api/memories?q=a&q=b")).status, 400);
  assert.equal((await json("/api/memories?q=a&limit=99")).status, 400);

  // 2. 在主会话产生一条含用户偏好、助手人设与长期事实的对话。
  await chat(
    "main",
    "请记一下：用户偏好:每天早起喝黑咖啡\n助手人设:回答直接不寒暄\n长期事实:服务器部署在东京区域",
    "run-main-1",
  );

  // 3. 立即执行主会话 Dream 整理：通过真实 pi SessionManager.inMemory + propose_notes 提交。
  const runRes = await json("/api/dream/run", "POST", {});
  assert.equal(runRes.status, 200);
  const state = dreamOverviewResponse.parse(runRes.body);
  assert.equal(state.lastRun?.status, "completed");
  assert.equal(state.cursors.main, "assistant-run-main-1");
  assert.deepEqual(state.lastRun?.changed, ["memory"]);
  assert.equal(state.pending.length, 2);

  // 4. main 同样需要人工确认资料建议。
  assert.deepEqual((await json("/api/profile")).body, { user: "", soul: "" });
  for (const proposal of state.pending) {
    assert.equal((await json(`/api/dream/pending/${proposal.id}`, "POST", { action: "apply" })).status, 200);
  }
  // 核对资料与长期记忆的真实写入。
  const profile = (await json("/api/profile")).body as { soul: string; user: string };
  assert.equal(profile.user, "每天早起喝黑咖啡");
  assert.equal(profile.soul, "回答直接不寒暄");
  const searched = memoriesResponse.parse((await json("/api/memories?q=东京")).body);
  assert.equal(searched.memories.length, 1);
  assert.equal(searched.memories[0]?.text, "服务器部署在东京区域");

  // 5. 无新消息时再次立即整理：不调用模型，不产生重复条目。
  const beforeCalls = model.requests.length;
  const secondRun = await json("/api/dream/run", "POST", {});
  assert.equal(secondRun.status, 200);
  assert.equal(model.requests.length, beforeCalls);
  assert.equal(dreamOverviewResponse.parse(secondRun.body).lastRun?.processed, 0);
});

test("Dream API reviews memory edits and deletions against the original version", async (t) => {
  const { json, chat } = await createFixture(t);
  const add = async (text: string) => memoryItem.parse((await json("/api/memories", "POST", { text })).body);
  const edit = await add("Original edit");
  const remove = await add("Original deletion");
  const missing = await add("Will be removed before review");
  await chat("main", [
    `修改记忆:${edit.id}:Proposed edit`,
    `删除记忆:${remove.id}`,
    `删除记忆:${missing.id}`,
    "长期事实:An automatic addition",
  ].join("\n"), "dream-review");
  const run = await json("/api/dream/run", "POST", {});
  assert.equal(run.status, 200);
  const { pending } = dreamOverviewResponse.parse((await json("/api/dream")).body);
  const proposal = (id: string) => {
    const item = pending.find((item) => item.memoryChange?.id === id);
    assert.ok(item);
    return item;
  };
  const decide = (id: string, action: "apply" | "dismiss") =>
    json(`/api/dream/pending/${proposal(id).id}`, "POST", { action });
  assert.equal(pending.length, 3);
  assert.deepEqual(proposal(edit.id).memoryChange, {
    id: edit.id, op: "edit", expectedVersion: { text: edit.text, updatedAt: edit.updatedAt },
  });
  assert.equal(proposal(edit.id).text, "Proposed edit");
  assert.equal(proposal(remove.id).text, remove.text);
  assert.equal((await json(`/api/memories/${edit.id}`)).body.text, edit.text);
  assert.equal((await json(`/api/memories/${remove.id}`)).status, 200);
  assert.equal(memoriesResponse.parse((await json("/api/memories?q=automatic")).body).memories.length, 1);
  assert.equal((await decide(edit.id, "apply")).status, 200);
  assert.equal((await json(`/api/memories/${edit.id}`)).body.text, "Proposed edit");
  assert.equal((await decide(remove.id, "apply")).status, 200);
  assert.equal((await json(`/api/memories/${remove.id}`)).status, 404);
  assert.equal((await json(`/api/memories/${missing.id}`, "DELETE", {
    expectedVersion: { text: missing.text, updatedAt: missing.updatedAt },
  })).status, 200);
  const stale = await decide(missing.id, "apply");
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, "stale_memory");
  assert.deepEqual(dreamOverviewResponse.parse((await json("/api/dream")).body).pending, [proposal(missing.id)]);
  const dismissed = await decide(missing.id, "dismiss");
  assert.equal(dismissed.status, 200);
  assert.deepEqual(dreamOverviewResponse.parse(dismissed.body).pending, []);
});

test("Dream integration: non-main chat holds shared instruction and profile suggestions in pending, and respects failure cursor boundary", async (t) => {
  const { json, chat, dataDir, service } = await createFixture(t);
  const {id} = await service.sessions.create("邮件");

  // 1. 设置共享指令并开启 Dream。
  const savedInst = await json(`/api/assistant/instructions`, "PUT", {
    instructions: "保持礼貌。",
  });
  assert.equal(savedInst.status, 200);
  assert.deepEqual(savedInst.body, { instructions: "保持礼貌。", includes: [] });

  const savedDream = await json("/api/dream", "PUT", { enabled: true });
  assert.equal(savedDream.status, 200);
  assert.equal(dreamOverviewResponse.parse(savedDream.body).enabled, true);
  assert.equal((await json("/api/dream", "PUT", { enabled: true, prompt: "removed" })).status, 400);

  // 2. 在邮件会话产生一条同时含会话规则与全局用户偏好的消息。
  await chat(
    id,
    "会话规则:邮件落款统一写 Best regards\n用户偏好:周末不看工作消息",
    "run-mail-1",
  );

  // 3. 运行会话 Dream：共享指令和用户偏好须等待确认。
  const mailRun = await json("/api/dream/run", "POST", {});
  assert.equal(mailRun.status, 200);
  const mailState = dreamOverviewResponse.parse(mailRun.body);
  assert.equal(mailState.lastRun?.status, "completed");
  assert.deepEqual(mailState.lastRun?.changed, []);
  assert.equal(mailState.pending.length, 2);
  const profileSuggestion = mailState.pending.find((entry) => entry.suggestedTarget === "user")!;
  const instructionsSuggestion = mailState.pending.find((entry) => entry.suggestedTarget === "instructions")!;
  assert.equal(profileSuggestion.reason, "global_from_session");
  assert.equal(profileSuggestion.text, "周末不看工作消息");

  // 全局 USER.md 未被非主会话直接污染。
  assert.equal(((await json("/api/profile")).body as { user: string }).user, "");
  // 用户确认前，共享指令不变。
  const afterInst = (await json(`/api/assistant/instructions`)).body as {
    instructions: string;
  };
  assert.equal(afterInst.instructions, "保持礼貌。");

  // 4. 全局概览能看到待决项；用户确认写入 USER.md 后生效并清空 pending。
  const overview = dreamOverviewResponse.parse((await json("/api/dream")).body);
  assert.equal(overview.pending.length, 2);
  const resolved = await json(
    `/api/dream/pending/${profileSuggestion.id}`,
    "POST",
    { action: "apply", target: "user" },
  );
  assert.equal(resolved.status, 200);
  assert.equal(dreamOverviewResponse.parse(resolved.body).pending.length, 1);
  const applied = await json(`/api/dream/pending/${instructionsSuggestion.id}`, "POST", { action: "apply" });
  assert.equal(applied.status, 200);
  assert.match(((await json("/api/assistant/instructions")).body as { instructions: string }).instructions, /邮件落款统一写 Best regards/);
  assert.equal(((await json("/api/profile")).body as { user: string }).user, "周末不看工作消息");

  // 5. 模拟整理轮模型失败（DREAM-FAIL）：状态诚实记为 failed，游标不推进。
  const prevCursor = mailState.cursors[id];
  await chat(id, "DREAM-FAIL", "run-mail-fail");
  const failedRun = await json("/api/dream/run", "POST", {});
  assert.equal(failedRun.status, 200);
  const failedState = dreamOverviewResponse.parse(failedRun.body);
  assert.equal(failedState.lastRun?.status, "failed");
  assert.equal(failedState.cursors[id], prevCursor);

  // 6. 记忆满 500 条时 POST /api/agent/memories 返回 409，不丢弃旧条目。
  const { renderMemoryMarkdown } = await import("../../src/modules/memory/storage/memory-markdown.js");
  await writeFile(
    join(dataDir, "state", "assistant", "memory.md"),
    renderMemoryMarkdown(Array.from({ length: 500 }, (_, i) => ({
      id: `m-${i}`,
      text: `fact-${i}`,
      source: "seed",
      createdAt: "2026-10-10T00:00:00.000Z",
      updatedAt: "2026-10-10T00:00:00.000Z",
    }))),
  );
  const fullRes = await json("/api/memories", "POST", { text: "overflow" });
  assert.equal(fullRes.status, 409);
});
