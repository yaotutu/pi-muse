import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createConversation } from "../../src/conversation/domain/conversation-service.js";
import type { ConversationHistoryPort, ConversationExecution } from "../../src/conversation/domain/ports.js";
import type { ConversationNotification, ExecutionEvent } from "../../src/conversation/domain/types.js";
import { createSessionHub } from "../../src/conversation/domain/conversation-hub.js";
import { createMessageFeedbackFixture } from "../support/message-session.js";

const deferred = <T = void>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
const until = async (condition: () => boolean) => {
  for (let i = 0; i < 100; i++) { if (condition()) return; await flush(); }
  assert.fail("condition did not settle");
};
const conversationFixture = async (t: TestContext) => {
  const facts: ConversationNotification[] = [];
  const calls: string[] = [];
  const published: Array<{ sessionId: string; piSessionId: string }> = [];
  let listener: (event: ExecutionEvent) => void = () => {};
  const done = deferred();
  const history: ConversationHistoryPort = {
    history: () => facts.map((fact) => ({ id: fact.id, role: "assistant", content: fact.text })),
    piSessionId: () => "unit-session", messageFacts: () => [],
    records: () => ({ turns: [], results: new Map() }), checkpoint: () => null,
    appendTurn: () => { calls.push("turn"); }, omitTurn: () => {}, restoreIfNoUser: () => {},
    appendResult: (result) => { calls.push(result.status); },
    appendScheduledResult: () => undefined,
    appendNotification: (fact) => { facts.push(fact); },
  };
  const session: ConversationExecution = {
    prompt: async () => { calls.push("prompt"); await done.promise; listener({ type: "assistant_end", reason: "stop", text: "done" }); },
    waitForIdle: async () => {},
    abort: async () => { calls.push("abort"); done.resolve(); },
    dispose: () => {}, syncContext: () => {},
    subscribe: (next) => { listener = next; return () => {}; },
  };
  const messageFeedback = await createMessageFeedbackFixture({
    sessionId: "main", piSessionId: "unit-session", facts: history.messageFacts,
  });
  t.after(messageFeedback.cleanup);
  const conversation = createConversation(
    { configured: true, runTimeoutMs: 5000 },
    {
      sessionId: "main",
      history,
      messages: messageFeedback.messages,
      openSession: async () => session,
      publishHistoryChange: (identity) => { published.push(identity); },
    },
  );
  return { conversation, calls, facts, published, done, history, session, messages: messageFeedback.messages };
};

test("hub permanently closes, drains successful creations even if another rejects", async (t) => {
  const fixture = await conversationFixture(t);
  let disposed = false;
  const good = deferred<typeof fixture.conversation>();
  const bad = deferred<typeof fixture.conversation>();
  const hub = createSessionHub((id) => id === "main" ? good.promise : bad.promise, async () => [{id:"main",updatedAt:new Date(0).toISOString()},{id:"00000000-0000-4000-8000-000000000001",updatedAt:new Date(0).toISOString()}]);
  const first = hub.forSession("main");
  const second = hub.forSession("00000000-0000-4000-8000-000000000001").catch(() => undefined);
  const closing = hub.closeAll();
  assert.throws(() => hub.forSession("00000000-0000-4000-8000-000000000002"), { code: "SHUTDOWN" });
  good.resolve({ ...fixture.conversation, close: async () => { disposed = true; return true; } });
  bad.reject(new Error("initialization failed"));
  await Promise.all([first, second, closing]);
  assert.equal(disposed, true);
  assert.equal(hub.closeAll(), closing);
});

test("retained session survives idle eviction but deletion closes its old generation", async (t) => {
  const id = "00000000-0000-4000-8000-000000000001";
  let exists = true;
  const hub = createSessionHub(async () => (await conversationFixture(t)).conversation,
    async () => exists ? [{ id, updatedAt: new Date(0).toISOString() }] : []);
  await hub.forSession(id);
  const retained = await hub.retainSession(id);
  assert.ok(retained);
  await hub.release(id);
  assert.equal(await hub.findSession(id), retained.conversation);
  await retained.conversation.notify("kept", "fact");
  await hub.deleteSession(id, async () => { exists = false; });
  await assert.rejects(retained.conversation.notify("late", "late"), /closed/);
  await assert.rejects(hub.forSession(id),{code:"SESSION_NOT_FOUND"});
  retained.release(); retained.release();
  await hub.closeAll();
});

test("queued notification can be cancelled before it is written to PI history", async (t) => {
  const { conversation, calls, done, facts, published } = await conversationFixture(t);
  const running = conversation.run({ sessionId: "main", runId: "chat", expectedRevision: "empty", message: { id: "user", content: "hello" } }, () => {});
  await until(() => calls.includes("prompt"));
  const controller = new AbortController();
  const queued = conversation.notify("late notification", "notification-cancelled", { signal: controller.signal });
  const observed = queued.catch((error: Error) => error.message);
  controller.abort();
  assert.equal(await observed, "Notification cancelled");
  done.resolve();
  await running;
  assert.deepEqual(facts, []);
  assert.deepEqual(published, [], "no notification invalidation after cancellation");
});

test("busy conversation queues factual notification without another model turn and deduplicates IDs", async (t) => {
  const { conversation, calls, done, facts, published } = await conversationFixture(t);
  const running = conversation.run({ sessionId: "main", runId: "chat", expectedRevision: "empty", message: { id: "user", content: "hello" } }, () => {});
  await until(() => calls.includes("prompt"));
  const delivered = conversation.notify("saved notification", "notification-1");
  assert.equal(facts.length, 0);
  done.resolve();
  await running;
  assert.deepEqual(await delivered, { notificationId: "notification-1", piSessionId: "unit-session", messageId: "notification-1" });
  await conversation.notify("saved notification", "notification-1");
  assert.deepEqual(facts, [{ id: "notification-1", text: "saved notification" }]);
  assert.deepEqual(published, [{ sessionId: "main", piSessionId: "unit-session" }]);
  assert.equal(calls.filter((call) => call === "prompt").length, 1);
});

test("notification invalidation is published only after a successful append", async (t) => {
  const { conversation, facts, history, published } = await conversationFixture(t);
  const successfulAppend = history.appendNotification;
  history.appendNotification = () => { throw new Error("disk failure"); };
  await assert.rejects(conversation.notify("disk failure", "notification-failed"), /disk failure/);
  assert.deepEqual([facts, published], [[], []]);
  history.appendNotification = successfulAppend;

  await conversation.notify("first delivery", "notification-once");
  assert.deepEqual(facts.map((fact) => fact.id), ["notification-once"]);
  assert.deepEqual(published, [{ sessionId: "main", piSessionId: "unit-session" }]);

  const originalAppend = history.appendNotification;
  let appendCalls = 0;
  history.appendNotification = (notification) => {
    appendCalls++;
    originalAppend(notification);
  };
  await conversation.notify("first delivery", "notification-once");
  assert.equal(appendCalls, 0);
  assert.equal(published.length, 1);
});
