import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { createFakeModel } from "../support/fake-model.js";
import { createServiceProcess } from "../support/service-process.js";
import { createTestClient, waitForTest } from "../support/http-client.js";
import { identitySnapshot } from "../../src/modules/identity/http/schemas.js";
import { approvalView } from "../../src/approvals/http/approvals-contract.js";
import { workspaceEvents } from "../../src/workspace/http/workspace-events-contract.js";

const fixture = async (t: TestContext) => {
  let model: Awaited<ReturnType<typeof createFakeModel>> | undefined;
  // 在进程支架之前登记provider回收，避免启动失败留下监听端口。
  t.after(async () => { try { await service?.close(); } finally { await model?.close(); } });
  let service: Awaited<ReturnType<typeof createServiceProcess>> | undefined;
  model = await createFakeModel();
  service = await createServiceProcess(t, { modelBaseUrl: model.baseUrl });
  const response = await fetch(service.baseUrl + "/api/session", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accessKey: service.accessKey }), signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, 200);
  const { token } = await response.json();
  const client = createTestClient(() => service!.baseUrl, token, 45_000, t.signal);
  await client.enableSkills(["memory", "write", "web"]);
  await client.json("/api/information/settings", { enabled: true, batchWindowSeconds: 3600 }, "PUT");
  return { service, model, token: token as string, client };
};
const terminalSuccess = (events: { type: string }[]) => assert.equal(events.at(-1)?.type, "RUN_FINISHED");
const userText = (value: unknown) => typeof value === "string" ? value : Array.isArray(value) ? value.map((item) => item.text ?? "").join("") : "";
const childRequest = (request: { messages: { role: string; content: unknown }[] }) =>
  request.messages.some((message) => message.role === "system" && userText(message.content).includes("You are Pi Muse's specialized "));

test("e2e: built entry authenticates, streams tools, persists state and restarts with the same token/history", { timeout: 90_000 }, async (t) => {
  const { service, client, token } = await fixture(t);
  assert.equal((await fetch(service.baseUrl + "/api/identity", { signal: AbortSignal.timeout(5000) })).status, 401);
  const wrong = await fetch(service.baseUrl + "/api/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accessKey: "wrong" }), signal: AbortSignal.timeout(5000) });
  assert.equal(wrong.status, 401);
  const health = await client.json("/api/health");
  const spec = await client.json("/openapi.json");
  assert.equal(health.serviceVersion.mode, "build");
  assert.deepEqual(health.serviceVersion, spec["x-service-version"]);
  assert.equal(spec.paths["/api/agent/tasks"], undefined);
  assert.equal((await client.request("/api/agent/tasks", { prompt: "legacy must not execute" })).status, 404);
  assert.match(await (await client.request("/docs")).text(), /scalar\.js/);
  const timeEvents = await client.run("现在几点", "main");
  terminalSuccess(timeEvents);
  assert.ok(timeEvents.some((event) => event.type === "TOOL_CALL_START" && event.toolCallName === "currentTime"));
  await client.run("记住E2E记忆", "main");
  const snapshot = identitySnapshot.parse(await client.json("/api/identity"));
  const memoriesList = (await client.json("/api/memories")) as { memories: Array<{ id: string; text: string }> };
  assert.ok(memoriesList.memories.some((memory) => memory.text.includes("E2E记忆")));
  assert.equal(Object.hasOwn(snapshot, "worker"), false);
  await client.json("/api/assistant/instructions", { instructions: "E2E-INSTRUCTIONS" }, "PUT");
  const before = await client.history("main");
  await service.restart();
  assert.deepEqual(await client.history("main"), before);
  assert.equal((await client.request("/api/identity")).status, 200, "auth.key and token survive process restart");
  assert.equal(await readFile(join(service.dataDir, "workspace/assistant/AGENTS.md"), "utf8"), "E2E-INSTRUCTIONS");
  assert.equal(typeof token, "string");
  terminalSuccess(await client.run("hello after restart", "main"));
  assert.match(JSON.stringify(await client.history("main")), /after restart/);
});

test("e2e: parent dispatches single, concurrent and chained subagents without a second task queue", { timeout: 90_000 }, async (t) => {
  const { service, model, client } = await fixture(t);
  terminalSuccess(await client.run("E2E single", "main"));
  const parallelStart = model.requests.length;
  terminalSuccess(await client.run("E2E parallel", "main"));
  const parallelChildren = model.requests.map((request, index) => ({ request, timing: model.requestTimings[index], index }))
    .filter(({ request, index }) => index >= parallelStart && childRequest(request) && !request.messages.some((message) => message.role === "tool"));
  assert.equal(parallelChildren.length, 2);
  assert.ok(Math.max(...parallelChildren.map(({ timing }) => timing.startedAt)) < Math.min(...parallelChildren.map(({ timing }) => timing.endedAt!)), "two provider requests must actually overlap");
  const chainStart = model.requests.length;
  terminalSuccess(await client.run("E2E chain", "main"));
  const chainChildren = model.requests.slice(chainStart).filter(childRequest);
  assert.equal(chainChildren.length, 2);
  assert.ok(chainChildren.some((request) => request.messages.some((message) => message.role === "user" && userText(message.content) === "Task: E2E previous E2E-CHAIN-SEED")));
  for (const request of model.requests.filter(childRequest)) {
    const names = (request.tools as { function: { name: string } }[]).map((tool) => tool.function.name);
    assert.ok(!names.some((name) => ["bash", "subagent", "schedule", "monitor", "instructions", "delegate_task"].includes(name)));
    assert.ok(!request.messages.some((message) => message.role === "user" && userText(message.content) === "E2E parallel"));
  }
  assert.ok((await readdir(join(service.dataDir, "sessions"))).every((name) => !name.startsWith("subagent-")));
  await assert.rejects(stat(join(service.dataDir, "tasks.json")), { code: "ENOENT" });
  const listed = (await client.json("/api/subagents")) as { subagents: Array<{ id: string }> };
  assert.deepEqual(listed.subagents.map((s) => s.id), ["sms", "browser", "habits", "dream", "agenda", "health"]);
});

test("e2e: subagent writes workspace instructions directly without approval", { timeout: 90_000 }, async (t) => {
  const { service, client } = await fixture(t);
  terminalSuccess(await client.run("请子代理写入", "main"));
  assert.deepEqual(await client.pending(), []);
  assert.deepEqual((await readdir(join(service.dataDir, "workspace"))).sort(), ["assistant", "files", "subagents"]);
  const target = join(service.dataDir, "workspace", "subagents", "sms", "AGENTS.md");
  assert.match(await readFile(target, "utf8"), /短信审批写入测试/);
  terminalSuccess(await client.run("现在几点", "main"));
});

for (const decision of ["approve", "deny", "cancel"] as const) {
  test(`e2e: skill save approval ${decision} preserves ownership and filesystem truth`, { timeout: 90_000 }, async (t) => {
    const { service, client } = await fixture(t);
    const running = await client.startRun("保存技能草稿", "main");
    // 主同步来源仍为 SSE ready 的完整集合，HTTP pending 只是补充只读入口。
    const action = await waitForTest(async () => (await client.pending()).find((item) => item.runId === running.runId), "skill approval");
    assert.equal(action.sessionId, running.sessionId);
    assert.equal(action.revision, 1);
    assert.equal(action.preview.type, "file_diff");
    assert.equal(action.preview.scope, "skill");
    assert.match(action.preview.after, /stop-check-skill/);
    assert.equal(action.preview.path, "stop-check-skill/SKILL.md");
    assert.equal(action.preview.before, "");
    assert.equal(action.preview.beforeExists, false);
    const target = join(service.dataDir, "assets", "skills", "stop-check-skill", "SKILL.md");
    await assert.rejects(stat(target), { code: "ENOENT" });
    if (decision === "cancel") {
      assert.equal((await client.json("/api/conversation/stop", { sessionId: running.sessionId, runId: running.runId })).stopped, true);
      const events = await running.done;
      assert.equal(events.at(-1)?.type, "RUN_ERROR");
    } else {
      assert.equal((await client.decideApproval(action.id, decision)).status, 200);
      terminalSuccess(await running.done);
    }
    const settled = await client.approval(action.id);
    assert.equal(settled.status, decision === "approve" ? "approved" : decision === "deny" ? "denied" : "cancelled");
    // 批准、执行开始、执行完成各推进 revision；拒绝/取消只有终态迁移。
    assert.equal(settled.revision, decision === "approve" ? 4 : 2);
    assert.equal(settled.execution?.status ?? null, decision === "approve" ? "succeeded" : null);
    assert.ok(settled.resolvedAt);
    assert.equal(settled.decidedAt === null, decision === "cancel");
    if (decision === "approve") assert.equal(await readFile(target, "utf8"), action.preview.after);
    else await assert.rejects(stat(target), { code: "ENOENT" });
    // 终态审批只出现在历史列表，pending 集合由 ready 给出且已为空。
    assert.deepEqual(await client.pending(), []);
    const page = await client.approvalPage(`?limit=1`);
    assert.equal(page.approvals.length, 1);
    assert.equal(page.approvals[0].id, action.id);
    assert.equal(Object.hasOwn(page.approvals[0], "preview"), false);
    assert.equal(page.hasMore, false);
    assert.equal(page.nextCursor, null);
    terminalSuccess(await client.run("现在几点", running.sessionId));
  });
}

test("e2e: Stop interrupts the child model and real slow HTTP socket, then the same agent remains usable", { timeout: 90_000 }, async (t) => {
  const { model, client } = await fixture(t);
  const started = model.requests.length;
  const child = await client.startRun("请子代理挂起", "main");
  await waitForTest(() => model.requests.length >= started + 2, "child provider request");
  const closedBefore = model.slowClosed();
  assert.equal((await client.json("/api/conversation/stop", { sessionId: child.sessionId, runId: child.runId })).stopped, true);
  assert.equal((await child.done).at(-1)?.type, "RUN_ERROR");
  await waitForTest(() => model.slowClosed() > closedBefore, "child provider disconnect");
  terminalSuccess(await client.run("现在几点", child.sessionId));
  let entered = false;
  let closed = false;
  const server = createServer((_request, response) => {
    entered = true;
    response.writeHead(200, { "Content-Type": "text/plain" }); response.write("partial body");
    response.once("close", () => { closed = true; });
  });
  t.after(async () => { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const web = await client.startRun(`E2E web http://127.0.0.1:${address.port}/slow`, child.sessionId);
  await waitForTest(() => entered, "real HTTP socket");
  const stopStart = Date.now();
  assert.equal((await client.json("/api/conversation/stop", { sessionId: web.sessionId, runId: web.runId })).stopped, true);
  assert.equal((await web.done).at(-1)?.type, "RUN_ERROR");
  await waitForTest(() => closed, "slow socket closed", 3000);
  assert.ok(Date.now() - stopStart < 3000, "must not wait for web transport timeout");
  terminalSuccess(await client.run("现在几点", web.sessionId));
});

test("e2e: chat contexts are isolated, files are global and deleted sessions never revive", {timeout:90_000}, async(t)=>{
  const {service,client}=await fixture(t);
  const owner=await client.createSession("owner");const other=await client.createSession("other");
  await client.json(`/api/assistant/instructions`,{instructions:"OWNER-CONTEXT"},"PUT");
  await writeFile(join(service.dataDir,"workspace","common.md"),"COMMON-WORKSPACE");
  const read=await client.run("读 common.md",other.id);
  assert.match(JSON.stringify(read),/COMMON-WORKSPACE/);
  terminalSuccess(await client.run("hello owner",owner.id));
  assert.doesNotMatch(JSON.stringify(await client.history(other.id)),/hello owner/);
  const removed=await client.deleteSession(owner.id);
  assert.deepEqual(removed,{ok:true,removed:{sessions:1,jobs:0},moved:{jobs:0}});
  assert.deepEqual(await client.history(owner.id),{sessionId:owner.id,piSessionId:null,messages:[],revision:"empty",lastRun:null});
  assert.deepEqual(await client.json("/api/conversation/stop",{sessionId:owner.id,runId:"late"}),{stopped:false});
  assert.ok(!(await client.json("/api/sessions")).sessions.some((s:{id:string})=>s.id===owner.id));
  await assert.rejects(stat(join(service.dataDir,"sessions",owner.id)),{code:"ENOENT"});
  assert.equal(await readFile(join(service.dataDir,"workspace","common.md"),"utf8"),"COMMON-WORKSPACE");
  assert.deepEqual((await readdir(join(service.dataDir,"workspace"))).sort(), ["assistant", "common.md", "files", "subagents"]);
});

test("e2e: workspace named SSE pushes ready state and real run status without memory invalidation frames", { timeout: 90_000 }, async (t) => {
  const { service, client } = await fixture(t);
  const stream = await client.subscribeEvents();
  t.after(async () => { await stream.close(); });
  // ready 是首帧且直接携带完整当前集合，不再是空对象通知。
  const readyFrame = await stream.next();
  assert.equal(readyFrame?.event, "ready");
  const ready = workspaceEvents.ready.parse(readyFrame!.data);
  assert.equal(typeof ready.instanceId, "string");
  assert.ok(Number.isFinite(Date.parse(ready.serverTime)));
  assert.deepEqual(ready.sessionStatuses, []);
  assert.deepEqual(ready.sessionPresences, []);
  assert.deepEqual(ready.pendingApprovals, []);
  // 真实 run 期间必须收到 session_status_updated（含终态），事件本身按各自 schema 校验。
  const running = await client.startRun("现在几点", "main");
  // 从事件流中取本轮终态帧；帧本身用契约 schema 校验，证明推送的是可展示状态而非空通知。
  const terminal = await (async () => {
    for (;;) {
      const frame = await stream.next();
      assert.ok(frame, "event stream ended before the run terminal status");
      assert.ok(["session_status_updated", "session_presence_updated", "approval_pending", "approval_updated", "conversation_updated"].includes(frame.event), `unexpected event ${frame.event}`);
      if (frame.event === "session_presence_updated") workspaceEvents.session_presence_updated.parse(frame.data);
      if (frame.event === "session_status_updated") {
        const status = workspaceEvents.session_status_updated.parse(frame.data);
        if (status.runId === running.runId && status.status !== "running") return status;
      }
    }
  })();
  terminalSuccess(await running.done);
  assert.equal(terminal.phase, null);
  assert.ok(terminal.endedAt);
  const readHistoryInvalidation = async () => {
    let next = await stream.next();
    while (next?.event === "session_presence_updated") {
      workspaceEvents.session_presence_updated.parse(next.data);
      next = await stream.next();
    }
    assert.equal(next?.event, "conversation_updated");
    const changed = workspaceEvents.conversation_updated.parse(next!.data);
    assert.equal(changed.sessionId, "main");
    assert.equal(changed.instanceId, ready.instanceId);
    assert.equal(changed.piSessionId, (await client.history("main")).piSessionId);
  };
  await readHistoryInvalidation();
  // 记忆写入不再发失效通知；下一条业务帧应属于新 run 而不是 memory/workspace_updated。
  await client.json("/api/memories", { text: "SSE-E2E" });
  const nextRun = await client.startRun("现在几点", "main");
  let next = await stream.next();
  while (next?.event === "session_presence_updated") {
    workspaceEvents.session_presence_updated.parse(next.data);
    next = await stream.next();
  }
  assert.equal(next?.event, "session_status_updated");
  assert.equal(workspaceEvents.session_status_updated.parse(next!.data).runId, nextRun.runId);
  // 排空本轮其余状态帧直到终态，避免把遗留增量误当作断流后的 EOF。
  for (;;) {
    const frame = await stream.next();
    assert.ok(frame);
    if (frame.event !== "session_status_updated") continue;
    const status = workspaceEvents.session_status_updated.parse(frame.data);
    if (status.runId === nextRun.runId && status.status !== "running") break;
  }
  terminalSuccess(await nextRun.done);
  await readHistoryInvalidation();
  const spec = await client.json("/openapi.json");
  assert.deepEqual(Object.keys(spec.paths["/api/events"].get.responses["200"]["x-sse-events"]).sort(),
    ["session_presence_updated", "session_status_updated", "approval_pending", "approval_updated", "conversation_updated",
      "session_directory_updated", "subagent_updated", "browser_updated", "agenda_updated", "health_updated", "schedules_updated", "notification_updated", "ready"].sort());
  assert.deepEqual(await client.json("/api/notifications"), { notifications: [], cursor: 0, hasMore: false });
  // 结束服务应关闭长连接，客户端读到 EOF。
  await service.stop();
  // 运行终态后还可能有最新的空闲头像帧；必须校验后排空，而非把它误认成额外业务操作。
  for (let remaining = await stream.next(); remaining; remaining = await stream.next()) {
    assert.equal(remaining.event, "session_presence_updated");
    assert.equal(workspaceEvents.session_presence_updated.parse(remaining.data).state, "idle");
  }
  assert.equal(await stream.next(), null);
});

test("e2e: ready carries a real approval, HTTP detail matches id/revision, reconnect loses nothing and terminal status survives disconnect", { timeout: 90_000 }, async (t) => {
  const { service, client } = await fixture(t);
  const first = await client.subscribeEvents();
  t.after(async () => { await first.close(); });
  assert.deepEqual(workspaceEvents.ready.parse((await first.next())!.data).pendingApprovals, []);
  const running = await client.startRun("保存技能草稿", "main");
  let pending: ReturnType<typeof workspaceEvents.approval_pending.parse> | undefined;
  let waiting: { pendingApprovalIds: string[]; phase: string | null } | undefined;
  for (;;) {
    const frame = await first.next();
    assert.ok(frame, "event stream ended before approval_pending");
    if (frame.event === "approval_pending") {
      const approval = workspaceEvents.approval_pending.parse(frame.data);
      if (approval.runId === running.runId) pending = approval;
    } else if (frame.event === "session_status_updated") {
      const status = workspaceEvents.session_status_updated.parse(frame.data);
      if (status.runId === running.runId && status.phase === "waiting_approval") waiting = status;
    }
    if (pending && waiting) break;
  }
  assert.equal(pending.revision, 1);
  assert.equal(pending.status, "pending");
  assert.equal(pending.preview.type, "file_diff");
  assert.equal(pending.preview.path, "stop-check-skill/SKILL.md");
  assert.equal(pending.preview.scope, "skill");
  assert.match(pending.preview.after, /stop-check-skill/);
  assert.ok(waiting.pendingApprovalIds.includes(pending.id));
  // HTTP 完整视图与 SSE 推送是同一 id、同一 revision、同一不可变预览。
  const detail = approvalView.parse(await client.approval(pending.id));
  assert.equal(detail.id, pending.id);
  assert.equal(detail.revision, pending.revision);
  assert.deepEqual(detail.preview, pending.preview);
  // 断线重连以新 ready 为同步边界：待审批集合完整恢复，不依赖丢失的增量。
  await first.close();
  const second = await client.subscribeEvents();
  t.after(async () => { await second.close(); });
  const reconnected = workspaceEvents.ready.parse((await second.next())!.data);
  assert.deepEqual(reconnected.pendingApprovals.map((item) => [item.id, item.revision]), [[pending.id, 1]]);
  assert.deepEqual(reconnected.sessionStatuses.map((item) => item.runId), [running.runId]);
  assert.equal((await client.decideApproval(pending.id, "approve")).status, 200);
  let settled: ReturnType<typeof workspaceEvents.approval_updated.parse> | undefined;
  let terminal: { status: string; endedAt: string | null } | undefined;
  for (;;) {
    const frame = await second.next();
    assert.ok(frame, "event stream ended before the run terminal status");
    if (frame.event === "approval_updated") {
      const approval = workspaceEvents.approval_updated.parse(frame.data);
      if (approval.id === pending.id) settled = approval;
    } else if (frame.event === "session_status_updated") {
      const status = workspaceEvents.session_status_updated.parse(frame.data);
      if (status.runId === running.runId && status.status !== "running") terminal = status;
    }
    if (settled && terminal) break;
  }
  // 轻量投影记录真实执行回执，最终 revision=4；不包含 preview/title。
  assert.equal(settled.status, "approved");
  assert.equal(settled.revision, 4);
  assert.equal(settled.execution?.status, "succeeded");
  assert.ok(settled.decidedAt && settled.resolvedAt);
  assert.equal(Object.hasOwn(settled, "preview"), false);
  assert.equal(Object.hasOwn(settled, "title"), false);
  terminalSuccess(await running.done);
  assert.equal(terminal.status, "succeeded");
  // 本轮新增输出与落盘结果都可读；断线后运行终态仍能通过 GET /api/runs/status 取回。
  const history = await client.history(running.sessionId);
  assert.match(JSON.stringify(history), /stop-check-skill|Saved user skill/);
  assert.equal(
    await readFile(join(service.dataDir, "assets", "skills", "stop-check-skill", "SKILL.md"), "utf8"),
    pending.preview.after,
  );
  await second.close();
  const final = await client.json(`/api/runs/status?sessionId=${encodeURIComponent(running.sessionId)}&runId=${encodeURIComponent(running.runId)}`);
  assert.equal(final.status.status, "succeeded");
  assert.equal(final.status.endedAt, terminal.endedAt);
  assert.deepEqual(final.status.pendingApprovalIds, []);
});
