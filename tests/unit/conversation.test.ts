import { supportsBusinessReference } from "../../src/modules/catalog.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { ConversationInput } from "../../src/conversation/domain/types.js";
import {
  collectConversationRecords,
  projectConversationHistory,
  textOf,
} from "../../src/conversation/runtime/history-projection.js";
import {
  RESULT_ENTRY_TYPE,
  TURN_ENTRY_TYPE,
  type ConversationRecords,
  type ConversationTurn,
} from "../../src/conversation/domain/types.js";
import { validateConversationInput } from "../../src/conversation/domain/validate-input.js";
import { ConversationError } from "../../src/conversation/domain/errors.js";

const turn: ConversationTurn = {
  userId: "user-id", text: "hello", runId: "run-id", assistantId: "assistant-run-id",
};
const assistant = (content: AssistantMessage["content"]): AssistantMessage => ({
  role: "assistant", content, api: "openai-completions", provider: "personal", model: "test-model",
  usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  stopReason: "stop", timestamp: 1,
});
const input = (content = turn.text, runId = "new-run"): ConversationInput => ({
  sessionId: "main", runId, expectedRevision: "leaf", message: { id: turn.userId, content },
});
const user: import("../../src/conversation/domain/types.js").HistoryMessage = { id: turn.userId, role: "user", content: turn.text };
const emptyRecords = (): ConversationRecords => ({ turns: [], results: new Map() });
const expectError = (code: string, runInput: ConversationInput, history: import("../../src/conversation/domain/types.js").HistoryMessage[] = [], records = emptyRecords()) =>
  assert.throws(() => validateConversationInput(runInput, history, records, "leaf"),
    (error) => error instanceof ConversationError && error.code === code);

test("history text extraction ignores non-text blocks and preserves text ordering", () => {
  assert.equal(textOf("raw text"), "raw text");
  assert.equal(textOf([{ type: "text", text: "a" }, { type: "image", data: "hidden" }, null, { type: "text", text: "b" }]), "ab");
  assert.equal(textOf({ content: "not a block array" }), "");
});

test("history projection merges assistant segments with stable IDs and tool links without mutating entries", () => {
  const manager = SessionManager.inMemory();
  manager.appendCustomEntry(TURN_ENTRY_TYPE, turn);
  manager.appendMessage({ role: "user", content: turn.text, timestamp: 1 });
  manager.appendMessage(assistant([{ type: "text", text: "first" }, { type: "toolCall", id: "call-id", name: "currentTime", arguments: { zone: "UTC" } }]));
  manager.appendMessage({ role: "toolResult", toolCallId: "call-id", toolName: "currentTime", content: [{ type: "text", text: "result" }], isError: false, timestamp: 1 });
  manager.appendMessage(assistant([{ type: "text", text: "second" }]));
  const branch = manager.getBranch();
  const before = structuredClone(branch);
  assert.deepEqual(projectConversationHistory(branch, supportsBusinessReference), [
    user,
    { id: turn.assistantId, role: "assistant", content: "first\n\nsecond", toolCalls: [{ id: "call-id", type: "function", function: { name: "currentTime", arguments: '{"zone":"UTC"}' } }] },
    { id: "tool-call-id", role: "tool", content: "result", toolCallId: "call-id" },
  ]);
  assert.deepEqual(branch, before);
});

test("history keeps text and active links when a saved reference type has been retired", () => {
  const manager = SessionManager.inMemory();
  const content = "Old goal; agenda item";
  const agenda = { kind: "agenda_item", id: "item", text: "agenda item", start: 10, end: content.length };
  manager.appendCustomEntry(TURN_ENTRY_TYPE, turn);
  manager.appendMessage({ role: "user", content: turn.text, timestamp: 1 });
  manager.appendMessage(assistant([{ type: "text", text: content }]));
  manager.appendCustomEntry(RESULT_ENTRY_TYPE, {
    runId: turn.runId, status: "completed",
    references: [{ kind: "goal", id: "old-goal", text: "Old goal", start: 0, end: 8 }, agenda],
  });
  assert.deepEqual(projectConversationHistory(manager.getBranch(), supportsBusinessReference), [
    user, { id: turn.assistantId, role: "assistant", content, references: [agenda] },
  ]);
});

test("history projection respects omissions and retains old turns across compaction entries", () => {
  const manager = SessionManager.inMemory();
  manager.appendCustomEntry(TURN_ENTRY_TYPE, turn);
  const old = manager.appendMessage({ role: "user", content: "omitted", timestamp: 1 });
  manager.appendContextEdit(old, null);
  const visible = manager.appendMessage({ role: "user", content: turn.text, timestamp: 2 });
  manager.appendCompaction("summary", visible, 100);
  manager.appendMessage(assistant([{ type: "text", text: "visible reply" }]));
  assert.deepEqual(projectConversationHistory(manager.getBranch(), supportsBusinessReference), [user, { id: turn.assistantId, role: "assistant", content: "visible reply" }]);
});

test("records preserve turn order and the latest result for each run", () => {
  const manager = SessionManager.inMemory();
  manager.appendCustomEntry(TURN_ENTRY_TYPE, turn);
  manager.appendCustomEntry(RESULT_ENTRY_TYPE, { runId: turn.runId, status: "failed" });
  manager.appendCustomEntry("other", { private: true });
  manager.appendCustomEntry(RESULT_ENTRY_TYPE, { runId: turn.runId, status: "completed" });
  const records = collectConversationRecords(manager.getBranch());
  assert.deepEqual(records.turns, [turn]);
  assert.deepEqual([...records.results.values()], [{ runId: turn.runId, status: "completed" }]);
});

test("validator accepts incremental messages and retries the last failed user without resending history", () => {
  assert.equal(validateConversationInput(input(), [], emptyRecords(), "leaf").user.id, user.id);
  const records: ConversationRecords = { turns: [turn], results: new Map([[turn.runId, { runId: turn.runId, status: "failed" }]]) };
  assert.equal(validateConversationInput(input(), [user], records, "leaf").replay, false);
  assert.deepEqual(validateConversationInput(input(), [user], records, "leaf").previous, turn);
  records.results.set(turn.runId, { runId: turn.runId, status: "completed" });
  // 只有同一成功 run 的原消息可绕过旧 revision 幂等重放；不同 run 不能重复成功消息。
  assert.equal(validateConversationInput({ ...input(turn.text, turn.runId), expectedRevision: "stale" }, [user], records, "leaf").replay, true);
  expectError("MESSAGE_ID_CONFLICT", input(), [user], records);
});

test("validator rejects malformed identities, stale revisions and message edits", () => {
  for (const sessionId of ["../evil", "x".repeat(65), "-bad"]) expectError("UNSUPPORTED_SESSION", { ...input(), sessionId });
  expectError("INVALID_INPUT", input(turn.text, ""));
  expectError("INVALID_INPUT", { ...input(), message: { id: " ", content: "hello" } });
  expectError("INVALID_INPUT", input(" "));
  expectError("INVALID_INPUT", input("x".repeat(32001)));
  expectError("RUN_ID_CONFLICT", input("changed", turn.runId), [], { turns: [turn], results: new Map() });
  expectError("HISTORY_CONFLICT", { ...input(), expectedRevision: "stale" }, [user]);
  expectError("MESSAGE_ID_CONFLICT", input("changed"), [user]);
  expectError("MESSAGE_ID_CONFLICT", input(), [user, { id: "next", role: "user", content: "later" }]);
});
