import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import test, { type TestContext } from "node:test";
import { serve } from "@hono/node-server";
import { createService, enableBuiltinSkills } from "../support/test-service.js";
import { createConfig } from "../../src/config/load-config.js";
import { createFakeModel } from "../support/fake-model.js";
import { agendaItemView } from "../../src/modules/agenda/http/agenda-contract.js";
import { notificationPage } from "../../src/shared/notification-contract.js";

type Service = Awaited<ReturnType<typeof createService>>;

/** 每项测试独占实例和 provider，任何初始化/断言失败都不会碰正式数据或遗留连接。 */
const fixture = async (t: TestContext, withModel = false) => {
  const dataDir = await mkdtemp(join(tmpdir(), "pi-muse-events-"));
  let service: Service | undefined;
  let model: Awaited<ReturnType<typeof createFakeModel>> | undefined;
  t.after(async () => {
    try { await service?.close(); }
    finally {
      try { await model?.close(); }
      finally { await rm(dataDir, { recursive: true, force: true }); }
    }
  });
  if (withModel) model = await createFakeModel();
  service = await createService(createConfig({
    server: { accessKey: "events-test-access" },
    ...(model ? { model: { baseUrl: model.baseUrl, id: "test-model", apiKey: "events-model-secret" } } : {}),
    runtime: { dataDir, runTimeoutMs: 10_000, schedulerIntervalMs: 60_000 },
  }));
  return { service, dataDir, headers: { Authorization: `Bearer ${service.auth.login("events-test-access")}` }, model };
};

const post = async (service: Service, headers: Record<string, string>, path: string, body: unknown) => service.app.request(path, {
  method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body),
});

type Frame = { event: string; data: any };

const connect = async (t: TestContext, service: Service, headers: Record<string, string>) => {
  const controller = new AbortController();
  const response = await service.app.request("/api/events", { headers, signal: controller.signal });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/event-stream/);
  assert.match(response.headers.get("cache-control") ?? "", /no-cache/);
  assert.equal(response.headers.get("x-accel-buffering"), "no");
  const reader = response.body!.getReader();
  t.after(async () => { controller.abort(); await reader.cancel().catch(() => {}); });
  const decoder = new TextDecoder();
  let buffer = "";

  const nextFrame = async (): Promise<Frame> => {
    while (true) {
      const idx = buffer.indexOf("\n\n");
      if (idx >= 0) {
        const frame = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        let event = "";
        const dataLines: string[] = [];
        for (const line of frame.split("\n")) {
          if (line.startsWith("event: ")) event = line.slice(7).trim();
          else if (line.startsWith("data: ")) dataLines.push(line.slice(6));
        }
        if (event) return { event, data: JSON.parse(dataLines.join("\n")) };
      }
      const { done, value } = await reader.read();
      assert.equal(done, false, "event stream ended unexpectedly");
      buffer += decoder.decode(value, { stream: true });
    }
  };

  const ready = await nextFrame();
  assert.equal(ready.event, "ready");
  assert.ok(ready.data.instanceId);
  return { nextFrame, reader, controller, ready: ready.data };
};

const until = async (check: () => boolean | Promise<boolean>) => {
  const deadline = Date.now() + 8000;
  while (!await check()) {
    assert.ok(Date.now() < deadline, "condition did not settle");
    await sleep(10);
  }
};

const drain = async (response: Response) => {
  assert.equal(response.status, 200);
  return response.text();
};

test("workspace events require Bearer auth and reconnect yields fresh ready snapshot", async (t) => {
  const { service, headers } = await fixture(t);
  for (const authorization of [undefined, "Bearer invalid", "Basic invalid"]) {
    const denied = await service.app.request("/api/events", { headers: authorization ? { Authorization: authorization } : {} });
    assert.equal(denied.status, 401);
    assert.deepEqual(await denied.json(), { error: "Unauthorized: open a new session" });
  }

  const first = await connect(t, service, headers);
  assert.deepEqual(first.ready.pendingApprovals, []);
  assert.deepEqual(first.ready.sessionStatuses, []);
  await first.reader.cancel();

  // 断线期间登记新待审批
  const action = await service.actions.submit("file_write", "Title while disconnected", {
    path: "notes.md", content: "offline hello", originalContent: "", baseVersion: "missing", beforeExists: "false",
  });

  // 重连时携带 Last-Event-ID 不应重放历史事件，首帧 ready 必须直接包含当前待审批集合
  const second = await connect(t, service, { ...headers, "Last-Event-ID": "not-a-replay-cursor" });
  assert.equal(second.ready.pendingApprovals.length, 1);
  assert.equal(second.ready.pendingApprovals[0].id, action.id);
  assert.equal(second.ready.pendingApprovals[0].preview.type, "file_diff");
  assert.equal(second.ready.pendingApprovals[0].preview.after, "offline hello");
});

test("user notification events identify persisted records and the cursor recovers changes after reconnect", async (t) => {
  const { service, headers } = await fixture(t);
  assert.equal((await service.app.request("/api/notifications")).status, 401);
  const stream = await connect(t, service, headers);
  const input = {
    kind: "job_finished", sourceId: "news-run-1", occurredAt: new Date().toISOString(), title: "每日新闻",
    target: { kind: "run", sessionId: "main", piSessionId: randomUUID(), runId: "news-run-1" },
    strategy: "conversation_only",
  } as const;
  const record = await service.notifications.publish(input);
  assert.deepEqual(await stream.nextFrame(), {
    event: "notification_updated", data: { instanceId: stream.ready.instanceId, notificationId: record.id },
  });
  assert.equal(record.delivery.system, "skipped");
  assert.equal((await service.notifications.publish(input)).id, record.id);
  await assert.rejects(service.notifications.publish({ ...input, title: "Different content" }), /different content/);
  await stream.reader.cancel();

  const second = await service.notifications.publish({ ...input, sourceId: "news-run-2", target: { ...input.target, runId: "news-run-2" } });
  const response = await post(service, headers, `/api/notifications/${record.id}/read`, {});
  assert.equal(response.status, 200);
  const read = await response.json();
  assert.ok(read.readAt);
  assert.deepEqual(await (await post(service, headers, `/api/notifications/${record.id}/read`, {})).json(), read);
  const reconnect = await connect(t, service, headers);
  assert.equal(reconnect.ready.instanceId, stream.ready.instanceId);
  const page = async (after: number) => {
    const res = await service.app.request(`/api/notifications?after=${after}&limit=1`, { headers });
    assert.equal(res.status, 200);
    return res.json();
  };
  assert.deepEqual(await page(record.revision), { notifications: [second], cursor: second.revision, hasMore: true });
  assert.deepEqual(await page(second.revision), { notifications: [read], cursor: read.revision, hasMore: false });
  assert.deepEqual(await (await service.app.request(`/api/notifications/${record.id}`, { headers })).json(), read);
  assert.equal((await service.app.request("/api/notifications?after=0&after=1", { headers })).status, 400);
  assert.equal((await service.app.request(`/api/notifications/${randomUUID()}`, { headers })).status, 404);
});

test("a due agenda reminder publishes one notification and one main conversation message", async (t) => {
  const { service, headers } = await fixture(t);
  const create = await post(service, headers, "/api/agenda/items", {
    title: "会话提醒测试",
    reminders: [{ kind: "absolute", at: new Date(Date.now() - 60_000).toISOString() }],
  });
  const item = agendaItemView.parse(await create.json());
  await service.agenda.sweepDue();
  assert.deepEqual(await service.agenda.sweepDue(), []);
  await until(() => service.notifications.list(0, 10).notifications[0]?.delivery.conversation === "delivered");

  const response = await service.app.request("/api/notifications", { headers });
  assert.equal(response.status, 200);
  const { notifications } = notificationPage.parse(await response.json());
  assert.equal(notifications.length, 1);
  const [notification] = notifications;
  assert.ok(notification);
  assert.equal(notification.kind, "agenda_reminder");
  assert.deepEqual(notification.target, { kind: "agenda_item", itemId: item.id });
  assert.equal(notification.delivery.system, "unavailable");
  const detail = agendaItemView.parse(await (await service.app.request(`/api/agenda/items/${item.id}`, { headers })).json());
  assert.equal(detail.reminders[0]?.triggeredAt, notification.occurredAt);
  const history = await (await service.app.request("/api/conversation?sessionId=main", { headers })).json();
  assert.deepEqual(history.messages.map(({ id, content }: { id: string; content: string }) => ({ id, content })), [
    { id: notification.id, content: `日程提醒\n\n${item.title}` },
  ]);
  assert.equal(history.lastRun, null);
});

test("approval notifications push approval_pending with full preview and approval_updated on resolution", async (t) => {
  const { service, headers } = await fixture(t);
  const stream = await connect(t, service, headers);

  for (const decision of ["approve", "deny", "cancel", "expire"] as const) {
    const pendingPromise = stream.nextFrame();
    const action = await service.actions.submit("file_write", `Title ${decision}`, {
      path: `${decision}.md`, content: `content-${decision}`, originalContent: "", baseVersion: "missing", beforeExists: "false",
    }, { timeoutMs: decision === "expire" ? 10 : 60_000 });

    const pendingFrame = await pendingPromise;
    assert.equal(pendingFrame.event, "approval_pending");
    assert.equal(pendingFrame.data.id, action.id);
    assert.equal(pendingFrame.data.status, "pending");
    assert.equal(pendingFrame.data.revision, 1);
    assert.equal(pendingFrame.data.preview.type, "file_diff");
    assert.equal(pendingFrame.data.preview.after, `content-${decision}`);

    const updatedPromise = stream.nextFrame();
    if (decision === "expire") {
      await sleep(20);
      await service.actions.expirePending();
    } else if (decision === "cancel") {
      await service.actions.cancel(action.id);
    } else {
      const res = await post(service, headers, `/api/approvals/${action.id}/decision`, { decision });
      assert.equal(res.status, 200);
    }

    const updatedFrame = await updatedPromise;
    assert.equal(updatedFrame.event, "approval_updated");
    assert.equal(updatedFrame.data.id, action.id);
    assert.equal(updatedFrame.data.status, decision === "cancel" ? "cancelled" : decision === "expire" ? "expired" : decision === "approve" ? "approved" : "denied");
    assert.equal(updatedFrame.data.revision, 2);
    assert.ok(updatedFrame.data.resolvedAt);
    assert.equal(Object.hasOwn(updatedFrame.data, "preview"), false);
  }
});

test("execution receipts push higher approval revisions without changing the human decision or resending previews", async (t) => {
  const { service, headers } = await fixture(t);
  const stream = await connect(t, service, headers);
  const action = await service.actions.submit("file_write", "Receipt", {
    path: "receipt.md", content: "planned", originalContent: "", beforeExists: "false", baseVersion: "missing",
  });
  assert.equal((await stream.nextFrame()).event, "approval_pending");
  await service.actions.resolveDecision(action.id, "approve");
  const authorized = (await stream.nextFrame()).data;
  assert.equal(authorized.revision, 2);
  assert.equal(authorized.execution, null);
  assert.equal(await service.actions.markExecuting(action.id), true);
  const started = await stream.nextFrame();
  assert.equal(started.event, "approval_updated");
  assert.equal(started.data.revision, 3);
  assert.equal(started.data.execution.status, "running");
  await service.actions.finishExecution(action.id, "succeeded", "Committed");
  const finished = await stream.nextFrame();
  assert.equal(finished.event, "approval_updated");
  assert.equal(finished.data.revision, 4);
  assert.equal(finished.data.execution.status, "succeeded");
  assert.equal(finished.data.decidedAt, authorized.decidedAt);
  assert.equal(finished.data.resolvedAt, authorized.resolvedAt);
  for (const field of ["preview", "payload", "title", "kind"]) assert.equal(Object.hasOwn(finished.data, field), false);
});

test("a persisted conversation notification pushes one identity-only invalidation frame", async (t) => {
  const { service, headers } = await fixture(t);
  const stream = await connect(t, service, headers);
  const conversation = await service.conversationHub.forSession("main");

  const receipt = await conversation.notify("information arrived", "workspace-notification-1");
  const frame = await stream.nextFrame();
  assert.deepEqual(frame, {
    event: "conversation_updated",
    data: {
      instanceId: stream.ready.instanceId,
      sessionId: "main",
      piSessionId: receipt.piSessionId,
    },
  });

  await conversation.notify("information arrived", "workspace-notification-1");
  const unexpected = await Promise.race([stream.nextFrame(), sleep(50).then(() => null)]);
  assert.equal(unexpected, null);
});

test("model conversation run pushes session_status_updated events and disconnecting events does not cancel a chat", async (t) => {
  const { service, headers, model } = await fixture(t, true);
  await enableBuiltinSkills(service, ["memory"]);
  const events = await connect(t, service, headers);

  const runPromise = post(service, headers, "/api/conversation/run", {
    sessionId: "main", runId: randomUUID(), expectedRevision: "empty",
    message: { id: randomUUID(), content: "记住我喜欢喝茶" },
  }).then(drain);

  // 接收运行状态推送
  let statusFrame = await events.nextFrame();
  while (statusFrame.event !== "session_status_updated") statusFrame = await events.nextFrame();
  assert.equal(statusFrame.event, "session_status_updated");
  assert.equal(statusFrame.data.sessionId, "main");
  assert.ok(statusFrame.data.revision >= 1);

  assert.match(await runPromise, /RUN_FINISHED/);
  assert.equal((await service.memory.list()).length, 1);

  // 验证事件流断开不影响正在运行的会话
  const conversation = await service.conversationHub.forSession("main");
  const revision = (await conversation.snapshot()).revision;
  const frozenPromise = post(service, headers, "/api/conversation/run", {
    sessionId: "main", runId: randomUUID(), expectedRevision: revision,
    message: { id: randomUUID(), content: "freeze" },
  }).then(drain);

  await until(() => model!.requests.length >= 3);
  await events.reader.cancel();
  assert.equal(conversation.isRunning(), true);
  await conversation.cancel();
  assert.match(await frozenPromise, /RUN_ERROR/);
});

test("tool execution pushes session_status_updated with steps and persists via GET /api/runs; ready carries no activities", async (t) => {
  const { service, headers } = await fixture(t, true);
  const events = await connect(t, service, headers);
  assert.equal(Object.hasOwn(events.ready, "activities"), false);

  const runId = randomUUID();
  const run = post(service, headers, "/api/conversation/run", {
    sessionId: "main", runId, expectedRevision: "empty",
    message: { id: randomUUID(), content: "现在几点" },
  }).then(drain);

  const frames: Frame[] = [];
  let finished: Frame | undefined;
  while (!finished) {
    const frame = await events.nextFrame();
    if (frame.event === "session_status_updated" && frame.data.runId === runId) {
      frames.push(frame);
      if (frame.data.status === "succeeded") finished = frame;
    }
  }
  assert.ok(frames.length >= 2);
  assert.ok(finished!.data.steps.some((step: { kind: string; toolName: string | null; title: string; status: string }) =>
    step.kind === "tool" && step.toolName === null && step.title === "查询当前时间" && step.status === "succeeded"));

  await run;

  const runsRes = await service.app.request("/api/runs?sessionId=main", { headers });
  assert.equal(runsRes.status, 200);
  const runsBody = await runsRes.json();
  assert.equal(runsBody.runs.length, 1);
  assert.equal(runsBody.runs[0].runId, runId);
  assert.equal(runsBody.runs[0].status, "succeeded");
  assert.equal(runsBody.runs[0].label, "查询当前时间");
  assert.ok(runsBody.runs[0].steps.some((step: { kind: string; toolName: string | null; title: string; status: string }) =>
    step.kind === "tool" && step.toolName === null && step.title === "查询当前时间" && step.status === "succeeded"));

  // Plain-text follow-up without tool calls must not pollute GET /api/runs,
  // while GET /api/runs/status still resolves its completed status.
  const convRes = await service.app.request("/api/conversation?sessionId=main", { headers });
  const convBody = await convRes.json();
  const plainRunId = randomUUID();
  await post(service, headers, "/api/conversation/run", {
    sessionId: "main", runId: plainRunId, expectedRevision: convBody.revision,
    message: { id: randomUUID(), content: "你好" },
  }).then(drain);

  const runsAfterPlain = await (await service.app.request("/api/runs?sessionId=main", { headers })).json();
  assert.equal(runsAfterPlain.runs.length, 1);
  assert.equal(runsAfterPlain.runs[0].runId, runId);
  const plainStatusRes = await service.app.request(`/api/runs/status?sessionId=main&runId=${plainRunId}`, { headers });
  assert.equal(plainStatusRes.status, 200);
  assert.equal((await plainStatusRes.json()).status.status, "succeeded");
});

test("live HTTP event connections end on service close and reject new subscriptions", async (t) => {
  const { service, headers } = await fixture(t);
  const server = serve({ fetch: service.app.fetch, hostname: "127.0.0.1", port: 0 });
  if (!server.listening) await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  t.after(async () => {
    if ("closeAllConnections" in server) server.closeAllConnections();
    if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const controller = new AbortController();
  t.after(() => controller.abort());
  const response = await fetch(`http://127.0.0.1:${address.port}/api/events`, { headers, signal: controller.signal });
  assert.equal(response.status, 200);
  const reader = response.body!.getReader();
  const first = await reader.read();
  assert.match(new TextDecoder().decode(first.value), /event: ready/);
  const next = reader.read();
  await service.close();
  assert.equal((await next).done, true);
});

test("remote chat, scheduled output, and reset invalidate their persisted session history", { timeout: 8000 }, async (t) => {
  const { service, headers } = await fixture(t, true);
  const { id } = await service.sessions.create("invalidation test");
  const conversation = await service.conversationHub.forSession(id);
  const stream = await connect(t, service, headers);
  const readHistory = async () => {
    const response = await service.app.request(`/api/conversation?sessionId=${id}`, { headers });
    assert.equal(response.status, 200);
    return response.json();
  };
  const invalidation = async (predicate?: (piSessionId: string) => boolean) => {
    while (true) {
      const frame = await stream.nextFrame();
      if (frame.event !== "conversation_updated") continue;
      assert.equal(frame.data.sessionId, id);
      const piSessionId = frame.data.piSessionId as string;
      if (!predicate || predicate(piSessionId)) return piSessionId;
    }
  };

  await post(service, headers, "/api/conversation/run", {
    sessionId: id, runId: randomUUID(), expectedRevision: "empty",
    message: { id: randomUUID(), content: "remote chat history" },
  }).then(drain);
  const oldPiSessionId = await invalidation();
  const chatHistory = await readHistory();
  assert.equal(chatHistory.piSessionId, oldPiSessionId);
  assert.ok(chatHistory.messages.some((message: { content: string }) => message.content === "remote chat history"));

  await conversation.writeScheduledResult("scheduled chat history", randomUUID());
  assert.equal(await invalidation(), oldPiSessionId);
  assert.ok((await readHistory()).messages.some((message: { content: string }) => message.content === "scheduled chat history"));

  assert.equal((await post(service, headers, `/api/sessions/${id}/reset`, {})).status, 200);
  const newPiSessionId = await invalidation((piSessionId) => piSessionId !== oldPiSessionId);
  assert.notEqual(newPiSessionId, oldPiSessionId);
  const resetHistory = await readHistory();
  assert.equal(resetHistory.piSessionId, newPiSessionId);
  assert.deepEqual(resetHistory.messages, []);
});

test("committed session directory changes invalidate other signed-in clients", { timeout: 5000 }, async (t) => {
  const { service, headers } = await fixture(t);
  const stream = await connect(t, service, headers);
  const nextDirectoryChange = async () => {
    for (;;) {
      const frame = await stream.nextFrame();
      if (frame.event === "session_directory_updated") {
        assert.deepEqual(frame.data, { instanceId: stream.ready.instanceId });
        return;
      }
    }
  };
  const created = await post(service, headers, "/api/sessions", { title: "Shared directory test" });
  assert.equal(created.status, 200);
  const { session } = await created.json();
  await nextDirectoryChange();
  const path = `/api/sessions/${session.id}`;
  const jsonHeaders = { ...headers, "Content-Type": "application/json" };
  const renamed = await service.app.request(path, {
    method: "PATCH", headers: jsonHeaders, body: JSON.stringify({ title: "Renamed from another client" }),
  });
  assert.equal(renamed.status, 200);
  await nextDirectoryChange();
  const preview = await service.app.request(`${path}/schedules`, { headers });
  const { scheduleRevision } = await preview.json();
  const removed = await service.app.request(path, {
    method: "DELETE", headers: jsonHeaders, body: JSON.stringify({ scheduleDisposition: "delete", scheduleRevision }),
  });
  assert.equal(removed.status, 200);
  await nextDirectoryChange();
  const directory = await service.app.request("/api/sessions", { headers });
  assert.deepEqual((await directory.json()).sessions.map((item: { id: string }) => item.id), ["main"]);
});

test("schedule changes publish invalidation while HTTP readback stays session-scoped", { timeout: 5000 }, async (t) => {
  const { service, headers } = await fixture(t);
  const { session } = await (await post(service, headers, "/api/sessions", { title: "Schedule scope" })).json();
  const stream = await connect(t, service, headers);
  const expectChange = async () => assert.deepEqual(await stream.nextFrame(), {
    event: "schedules_updated", data: { instanceId: stream.ready.instanceId },
  });
  const job = await service.jobs.add("Read saved schedule", true, "08:30", session.id);
  await expectChange();
  const get = (sessionId: string) => service.app.request(`/api/jobs?sessionId=${sessionId}`, { headers });
  const owned = await (await get(session.id)).json();
  const other = await (await get("main")).json();
  assert.deepEqual(owned.jobs.map((item: { id: string }) => item.id), [job.id]);
  assert.deepEqual(other.jobs, []);
  const paused = await post(service, headers, `/api/jobs/${job.id}/control`, { action: "pause" });
  assert.equal(paused.status, 200);
  await expectChange();
  const after = await (await get(session.id)).json();
  assert.equal(after.jobs[0].status, "paused");
});

test("subagent mutations emit coalesced subagent_updated events on /api/events", async (t) => {
  const { service, headers } = await fixture(t);
  const stream = await connect(t, service, headers);

  const nextDomainEvent = async (domain: string, scope: string) => {
    while (true) {
      const frame = await Promise.race([
        stream.nextFrame(),
        sleep(3000).then(() => { throw new Error(`timed out waiting for subagent_updated ${domain}:${scope}`); }),
      ]);
      if (frame.event === "subagent_updated" && frame.data.subagentId === domain && frame.data.scope === scope) {
        return frame.data as { instanceId: string; domain: string; scope: string };
      }
    }
  };

  const settingsRes = await service.app.request("/api/information/settings", {
    method: "PUT",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: true, batchWindowSeconds: 60 }),
  });
  assert.equal(settingsRes.status, 200);
  const settingsEvent = await nextDomainEvent("sms", "settings");
  assert.equal(settingsEvent.instanceId, stream.ready.instanceId);

  const prefsRes = await service.app.request("/api/information/preferences", {
    method: "PUT",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ instructions: "Always notify security alerts." }),
  });
  assert.equal(prefsRes.status, 200);
  await nextDomainEvent("sms", "preferences");

  const itemsRes = await service.app.request("/api/information/items", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ items: [{ source: "sms", externalId: "sse-1", content: "alert" }] }),
  });
  assert.equal(itemsRes.status, 200);
  await nextDomainEvent("sms", "items");

  const habitRes = await service.app.request("/api/habits/sms", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ text: "Ignore promo texts" }),
  });
  assert.equal(habitRes.status, 200);
  await nextDomainEvent("sms", "habits");
});


test("committed health edits invalidate without carrying personal data", { timeout: 5000 }, async (t) => {
  const { service, headers } = await fixture(t);
  const stream = await connect(t, service, headers);
  const profilePath = "/api/health/profile";
  const written = await service.app.request(profilePath, {
    method: "PATCH", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ heightCm: 162 }),
  });
  assert.equal(written.status, 200);
  assert.deepEqual(await stream.nextFrame(), {
    event: "health_updated", data: { instanceId: stream.ready.instanceId },
  });
  assert.deepEqual(await (await service.app.request(profilePath, { headers })).json(), { heightCm: 162 });
});
