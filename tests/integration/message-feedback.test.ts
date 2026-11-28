import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { test, type TestContext } from "node:test";
import { createFakeModel } from "../support/fake-model.js";
import { createConfig } from "../../src/config/load-config.js";
import { createService } from "../support/test-service.js";
import { conversationResponse } from "../../src/conversation/http/schemas.js";
import { messageFeedbackResponse } from "../../src/conversation/http/messages-contract.js";

type Snapshot = ReturnType<typeof conversationResponse.parse>;

const fixture = async (t: TestContext) => {
  const dataDir = await mkdtemp(join(tmpdir(), "pi-muse-message-feedback-"));
  const model = await createFakeModel();
  const config = createConfig({
    server: { host: "127.0.0.1" },
    model: { baseUrl: model.baseUrl, id: "test-model", apiKey: "fake-test-key" },
    runtime: { dataDir },
  });
  let service = await createService(config);
  const headers = {
    Authorization: `Bearer ${service.auth.login()}`,
    "Content-Type": "application/json",
  };
  const close = async () => {
    await service.close();
    service = await createService(config);
  };
  t.after(async () => {
    try { await service.close(); } finally {
      try { await model.close(); } finally { await rm(dataDir, { recursive: true, force: true }); }
    }
  });
  const request = (path: string, init?: RequestInit) =>
    service.app.request(path, { headers, ...init });
  const get = async (sessionId: string) => {
    const response = await request(`/api/conversation?sessionId=${encodeURIComponent(sessionId)}`);
    assert.equal(response.status, 200);
    return conversationResponse.parse(await response.json());
  };
  const runToCompletion = async (sessionId: string, text: string, ids = { run: randomUUID(), message: randomUUID() }) => {
    const before = await get(sessionId);
    const response = await request("/api/conversation/run", {
      method: "POST",
      body: JSON.stringify({
        sessionId,
        runId: ids.run,
        expectedRevision: before.revision,
        message: { id: ids.message, content: text },
      }),
    });
    assert.equal(response.status, 200);
    const stream = await response.text();
    assert.match(stream, /RUN_FINISHED/);
    return { ids, stream, before };
  };
  const feedback = async (
    path: string,
    init?: RequestInit,
  ): Promise<{ status: number; body: unknown }> => {
    const response = await request(path, init);
    return { status: response.status, body: await response.json().catch(() => undefined) };
  };
  return { dataDir, request, get, runToCompletion, feedback, restart: close, service: () => service };
};

const targetMessage = (snapshot: Snapshot, role: "user" | "assistant") => {
  const message = snapshot.messages.find((item) => item.role === role);
  assert.ok(message?.metadata && message.feedback);
  return message as typeof message & {
    metadata: NonNullable<typeof message.metadata>;
    feedback: NonNullable<typeof message.feedback>;
  };
};

test("message feedback persists full events, coordinates sessions, and never changes chat history", async (t) => {
  const h = await fixture(t);
  const sessionId = (await h.service().sessions.create("feedback")).id;
  const first = await h.runToCompletion(sessionId, "hello");
  const afterRun = await h.get(sessionId);
  const user = targetMessage(afterRun, "user");
  const assistant = targetMessage(afterRun, "assistant");
  assert.equal(user.metadata.source, "chat");
  assert.equal(user.metadata.feedbackAvailable, true);
  assert.ok(afterRun.piSessionId);

  const reactionPath = (id: string) =>
    `/api/sessions/${sessionId}/messages/${encodeURIComponent(id)}/feedback/reaction`;
  let result = await h.feedback(reactionPath(user.id), {
    method: "PUT", body: JSON.stringify({ piSessionId: afterRun.piSessionId, reaction: "like" }),
  });
  assert.equal(result.status, 200);
  assert.equal(messageFeedbackResponse.parse(result.body).reaction, "like");
  result = await h.feedback(reactionPath(user.id), {
    method: "PUT", body: JSON.stringify({ piSessionId: afterRun.piSessionId, reaction: "dislike" }),
  });
  assert.equal(messageFeedbackResponse.parse(result.body).reaction, "dislike");
  result = await h.feedback(reactionPath(user.id), {
    method: "PUT", body: JSON.stringify({ piSessionId: afterRun.piSessionId, reaction: null }),
  });
  assert.equal(messageFeedbackResponse.parse(result.body).reaction, null);

  const commentPath = (id: string) =>
    `/api/sessions/${sessionId}/messages/${encodeURIComponent(id)}/feedback/comments`;
  result = await h.feedback(commentPath(assistant.id), {
    method: "POST", body: JSON.stringify({ piSessionId: afterRun.piSessionId, text: " first " }),
  });
  assert.equal(result.status, 200);
  let current = messageFeedbackResponse.parse(result.body);
  assert.equal(current.comments.length, 1);
  assert.equal(current.comments[0]!.text, "first");
  const commentId = current.comments[0]!.id;
  result = await h.feedback(`${commentPath(assistant.id)}/${commentId}`, {
    method: "PATCH", body: JSON.stringify({ piSessionId: afterRun.piSessionId, text: "edited" }),
  });
  current = messageFeedbackResponse.parse(result.body);
  assert.notEqual(current.comments[0]!.updatedAt, current.comments[0]!.createdAt);
  assert.equal(current.comments[0]!.text, "edited");

  const eventsResponse = await h.feedback(
    `/api/sessions/${sessionId}/messages/${encodeURIComponent(assistant.id)}/feedback/events?piSessionId=${encodeURIComponent(afterRun.piSessionId)}`,
  );
  assert.equal(eventsResponse.status, 200);
  const events = (eventsResponse.body as { events: Array<{ type: string; fromText?: string; toText?: string }> }).events;
  assert.deepEqual(events.map((event) => event.type), ["comment_added", "comment_edited"]);
  assert.equal(events[1]!.fromText, "first");
  assert.equal(events[1]!.toText, "edited");
  const userEvents = await h.feedback(
    `/api/sessions/${sessionId}/messages/${encodeURIComponent(user.id)}/feedback/events?piSessionId=${encodeURIComponent(afterRun.piSessionId)}`,
  );
  assert.deepEqual(
    (userEvents.body as { events: Array<{ type: string }> }).events.map((event) => event.type),
    ["reaction_changed", "reaction_changed", "reaction_changed"],
  );

  const afterFeedback = await h.get(sessionId);
  assert.equal(afterFeedback.revision, afterRun.revision);
  assert.equal(afterFeedback.messages.length, afterRun.messages.length);
  assert.equal(afterFeedback.messages.find((item) => item.id === assistant.id)?.feedback?.comments.length, 1);

  // 服务重启后重新投影 PI 事实并读取独立反馈文件，不迁移或清空真实历史。
  await h.restart();
  const restarted = await h.get(sessionId);
  assert.equal(restarted.piSessionId, afterRun.piSessionId);
  assert.equal(restarted.messages.find((item) => item.id === assistant.id)?.feedback?.comments[0]?.text, "edited");

  // completed 幂等重放必须仍是可反馈历史，而不是被当作当前生成轮。
  const replay = await h.request("/api/conversation/run", {
    method: "POST",
    body: JSON.stringify({
      sessionId,
      runId: first.ids.run,
      expectedRevision: "stale-after-completion",
      message: { id: first.ids.message, content: "hello" },
    }),
  });
  assert.equal(replay.status, 200);
  const replayStream = await replay.text();
  const snapshotMessage = JSON.parse(replayStream.split("\n").find((line) => line.includes('"MESSAGES_SNAPSHOT"'))!.slice(6)) as {
    messages: Array<{ id: string; metadata?: { feedbackAvailable: boolean } }>;
  };
  assert.equal(snapshotMessage.messages.find((item) => item.id === assistant.id)?.metadata?.feedbackAvailable, true);

  // 反馈期间模型可继续运行；只有当前 run 的目标不可用，旧历史仍可操作。
  const beforeFreeze = await h.get(sessionId);
  const freezeIds = { run: randomUUID(), message: randomUUID() };
  const freezeResponse = h.request("/api/conversation/run", {
    method: "POST",
    body: JSON.stringify({
      sessionId, runId: freezeIds.run, expectedRevision: beforeFreeze.revision,
      message: { id: freezeIds.message, content: "freeze" },
    }),
  });
  // 等到 run_started 后用独立 HTTP 读当前快照并反馈旧消息。
  let runningSnapshot = await h.get(sessionId);
  let currentUser = runningSnapshot.messages.find((item) => item.id === freezeIds.message);
  for (let attempt = 0; !currentUser && attempt < 50; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    runningSnapshot = await h.get(sessionId);
    currentUser = runningSnapshot.messages.find((item) => item.id === freezeIds.message);
  }
  assert.equal(currentUser?.metadata?.feedbackAvailable, false);
  const currentReaction = await h.feedback(reactionPath(currentUser!.id), {
    method: "PUT", body: JSON.stringify({ piSessionId: runningSnapshot.piSessionId, reaction: "like" }),
  });
  assert.equal(currentReaction.status, 404);
  const oldReaction = await h.feedback(reactionPath(user.id), {
    method: "PUT", body: JSON.stringify({ piSessionId: runningSnapshot.piSessionId, reaction: "like" }),
  });
  assert.equal(oldReaction.status, 200);
  assert.equal((await h.request("/api/conversation/stop", {
    method: "POST",
    body: JSON.stringify({ sessionId, runId: freezeIds.run }),
  })).status, 200);
  assert.match(await (await freezeResponse).text(), /RUN_ERROR/);

  // reset 生成新 piSessionId；旧反馈代次拒绝且文件不迁移到新会话。
  const reset = await h.request(`/api/sessions/${sessionId}/reset`, {
    method: "POST", body: JSON.stringify({}),
  });
  assert.equal(reset.status, 200);
  const newPiSessionId = (await h.get(sessionId)).piSessionId!;
  assert.notEqual(newPiSessionId, afterRun.piSessionId);
  const oldSessionCall = await h.feedback(reactionPath(user.id), {
    method: "PUT", body: JSON.stringify({ piSessionId: afterRun.piSessionId, reaction: "like" }),
  });
  assert.equal(oldSessionCall.status, 409);
  await assert.rejects(stat(join(h.dataDir, "sessions", sessionId, "feedback")), { code: "ENOENT" });
  const { DatabaseSync } = await import("node:sqlite");
  const sqlite = new DatabaseSync(join(h.dataDir, "state", "main.sqlite"));
  try {
    const remainingEvents = sqlite
      .prepare("SELECT COUNT(*) AS count FROM message_feedback_events WHERE session_id = ?")
      .get(sessionId) as { count: number };
    const remainingStates = sqlite
      .prepare("SELECT COUNT(*) AS count FROM message_feedback_states WHERE session_id = ?")
      .get(sessionId) as { count: number };
    assert.equal(remainingEvents.count, 0);
    assert.equal(remainingStates.count, 0);
  } finally {
    sqlite.close();
  }
  const newSnapshot = await h.get(sessionId);
  assert.equal(newSnapshot.piSessionId, newPiSessionId);
  assert.deepEqual(newSnapshot.messages, []);

  const preview = await h.request(`/api/sessions/${sessionId}/schedules`);
  const { scheduleRevision } = await preview.json();
  const deleteResult = await h.request(`/api/sessions/${sessionId}`, { method: "DELETE", body: JSON.stringify({ scheduleDisposition: "delete", scheduleRevision }) });
  assert.equal(deleteResult.status, 200);
  const missing = await h.feedback(reactionPath(user.id), {
    method: "PUT", body: JSON.stringify({ piSessionId: newPiSessionId, reaction: "like" }),
  });
  assert.equal(missing.status, 404);
});

test("message feedback validates auth, ownership, notification facts, and raw event scope", async (t) => {
  const h = await fixture(t);
  const conversation = await h.service().conversationHub.forSession("main");
  await conversation.notify("notification fact", "feedback-notification");
  const snapshot = await h.get("main");
  const notification = snapshot.messages.find((item) => item.id === "feedback-notification");
  assert.ok(notification?.metadata && notification.feedback);
  assert.equal(notification.metadata!.source, "notification");
  assert.equal(notification.metadata!.feedbackAvailable, true);
  const piSessionId = snapshot.piSessionId;
  assert.ok(piSessionId);

  const base = `/api/sessions/main/messages/feedback-notification/feedback`;
  assert.equal((await h.feedback(`${base}?piSessionId=${encodeURIComponent(piSessionId)}`)).status, 200);
  assert.equal((await h.feedback(`${base}?piSessionId=other-session`)).status, 409);
  assert.equal((await h.service().app.request(base)).status, 401);
  assert.equal((await h.feedback(`/api/sessions/00000000-0000-4000-8000-000000000099/messages/x/feedback?piSessionId=s`)).status, 404);

  const eventsPath = `${base}/events?piSessionId=${encodeURIComponent(piSessionId)}`;
  const events = (await (await h.feedback(eventsPath)).body as { events: unknown[] }).events;
  assert.deepEqual(events, []);

  // 通知也支持独立收藏（saved）与按条件列表检索；不改变现有反应或评论。
  const savedNotify = await h.feedback(`${base}/saved`, {
    method: "PUT",
    body: JSON.stringify({ piSessionId, saved: true }),
  });
  assert.equal(savedNotify.status, 200);
  assert.equal((savedNotify.body as { saved: boolean }).saved, true);
  assert.equal((savedNotify.body as { reaction: string | null }).reaction, null);

  const listSaved = await h.feedback(`/api/sessions/main/messages/feedback?piSessionId=${encodeURIComponent(piSessionId)}&saved=true`);
  assert.equal(listSaved.status, 200);
  const savedItems = (listSaved.body as {
    items: Array<{ messageId: string; feedback: { reaction: string | null; saved: boolean; comments: unknown[] } }>;
  }).items;
  assert.equal(savedItems.length, 1);
  assert.equal(savedItems[0]?.messageId, "feedback-notification");
  assert.equal(savedItems[0]?.feedback.saved, true);

  const savedEvents = ((await h.feedback(eventsPath)).body as {
    events: Array<{ type: string; from?: boolean; to?: boolean }>;
  }).events;
  assert.equal(savedEvents.length, 1);
  assert.equal(savedEvents[0]?.type, "saved_changed");
  assert.equal(savedEvents[0]?.from, false);
  assert.equal(savedEvents[0]?.to, true);

  await h.feedback(`${base}/reaction`, {
    method: "PUT",
    body: JSON.stringify({ piSessionId, reaction: "like" }),
  });
  const combined = await h.feedback(
    `/api/sessions/main/messages/feedback?piSessionId=${encodeURIComponent(piSessionId)}&saved=true&reaction=like`,
  );
  assert.equal(combined.status, 200);
  const combinedItems = (combined.body as {
    items: Array<{ messageId: string; feedback: { reaction: string | null; saved: boolean } }>;
  }).items;
  assert.equal(combinedItems.length, 1);
  assert.equal(combinedItems[0]?.feedback.reaction, "like");
  assert.equal(combinedItems[0]?.feedback.saved, true);

  const unsavedList = await h.feedback(
    `/api/sessions/main/messages/feedback?piSessionId=${encodeURIComponent(piSessionId)}&saved=false`,
  );
  assert.equal(unsavedList.status, 200);
  assert.deepEqual((unsavedList.body as { items: unknown[] }).items, []);

  const invalidListQuery = await h.feedback(`/api/sessions/main/messages/feedback?piSessionId=${encodeURIComponent(piSessionId)}&saved=maybe`);
  assert.equal(invalidListQuery.status, 400);
  assert.equal((await h.feedback(`/api/sessions/main/messages/feedback?piSessionId=other-session`)).status, 409);

  // 通知没有 runId；空闲和流式运行期间都不能被空 runId 比较误禁用。
});
