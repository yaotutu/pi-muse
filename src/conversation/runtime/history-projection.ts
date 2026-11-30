import type {
  SessionEntry,
  SessionMessageEntry,
} from "@earendil-works/pi-coding-agent";
import {
  RESULT_ENTRY_TYPE,
  TURN_ENTRY_TYPE,
  type ConversationHistory,
  type HistoryMessage,
  type ConversationRecords,
  type ConversationResult,
  type ConversationTurn,
} from "../domain/types.js";
import { referencesMatchContent, type BusinessReference } from "../../shared/business-reference.js";
import type { ConversationAttachmentView } from "../domain/attachments.js";
import type { MessageExecutionFact } from "../messages/types.js";
import type { DreamMessage } from "../../modules/dream/domain/types.js";
import { agendaReceiptOf, notificationSubagentIdOf, notificationIdOf, scheduledRunIdOf } from "./notification-message.js";

/** 从 pi 的文本/内容块中提取可展示文本；非文本内容保持不可见。 */
export const textOf = (content: unknown): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content
          .filter(
            (x): x is { type: "text"; text: string } =>
              x?.type === "text" && typeof x.text === "string",
          )
          .map((x) => x.text)
          .join("")
      : "";

/**
 * 从 append-only entry 中读取会话控制记录。
 * custom entry 只是审计和 UI 元数据，不参与模型上下文。
 */
export const collectConversationRecords = (
  branch: readonly SessionEntry[],
): ConversationRecords => {
  const turns: ConversationTurn[] = [];
  const results = new Map<string, ConversationResult>();
  for (const entry of branch) {
    if (entry.type !== "custom") continue;
    if (entry.customType === TURN_ENTRY_TYPE)
      turns.push(entry.data as ConversationTurn);
    if (entry.customType === RESULT_ENTRY_TYPE) {
      const result = entry.data as ConversationResult;
      results.set(result.runId, result);
    }
  }
  return { turns, results };
};

const toolCallsOf = (
  message: Extract<SessionMessageEntry["message"], { role: "assistant" }>,
) =>
  (Array.isArray(message.content) ? message.content : []).flatMap((x) => {
    const block = x as
      | { type: string; id?: unknown; name?: unknown; arguments?: unknown }
      | undefined;
    return block?.type === "toolCall" && typeof block.id === "string"
      ? [
          {
            id: block.id,
            type: "function" as const,
            function: {
              name: String(block.name ?? ""),
              arguments: JSON.stringify(block.arguments ?? {}),
            },
          },
        ]
      : [];
});

const imageBlocksOf = (content: unknown) =>
  Array.isArray(content)
    ? content.filter(
        (block): block is { type: "image"; data: string; mimeType: string } =>
          block?.type === "image" && typeof block.data === "string" && typeof block.mimeType === "string",
      )
    : [];

const attachmentsWithHistoryImages = (
  attachments: readonly ConversationAttachmentView[] | undefined,
  messageContent: unknown,
) => {
  if (!attachments?.length) return undefined;
  const images = imageBlocksOf(messageContent);
  let imageIndex = 0;
  return attachments.map((attachment) => {
    if (attachment.kind !== "image") return attachment;
    const image = images[imageIndex++];
    return image ? { ...attachment, image: { mimeType: image.mimeType, dataBase64: image.data } } : attachment;
  });
};

/**
 * 将 pi 当前分支投影为客户端历史。
 *
 * 这里保留原有稳定 ID、工具调用关联和 context edit 语义：
 * - 被 context edit 删除的 message 不出现在展示历史；
 * - 同一轮多个 assistant message 合并为一条；
 * - custom entry 不直接暴露给客户端。
 */
export const projectConversationHistory = (
  branch: readonly SessionEntry[],
  supportsReference: (kind: string) => boolean,
): ConversationHistory => {
  const omitted = new Set(
    branch
      .filter((x) => x.type === "context_edit" && x.replacement === null)
      .map((x) => (x.type === "context_edit" ? x.targetId : "")),
  );
  const messages: HistoryMessage[] = [];
  let turn: ConversationTurn | undefined;
  let merged:
    | {
        id: string;
        role: "assistant";
        content: string;
        references?: BusinessReference[];
        toolCalls?: NonNullable<
          Extract<HistoryMessage, { role: "assistant" }>["toolCalls"]
        >;
      }
    | undefined;

  for (const entry of branch) {
    if (entry.type === "custom" && entry.customType === TURN_ENTRY_TYPE) {
      turn = entry.data as ConversationTurn;
      merged = undefined;
    }
    if (entry.type === "custom" && entry.customType === RESULT_ENTRY_TYPE && merged && turn) {
      const result = entry.data as ConversationResult;
      if (result.runId === turn.runId && merged.id === turn.assistantId && result.status === "completed") {
        // 历史记录可包含已下线的引用类型，保留正文和仍受支持的引用。
        const references = result.references?.filter((reference) => supportsReference(reference.kind));
        if (references?.length && referencesMatchContent(merged.content, references)) merged.references = references;
      }
    }
    if (entry.type !== "message" || omitted.has(entry.id)) continue;
    const { message } = entry;
    if (message.role === "user") {
      // 附件正文/图片标签只进模型上下文；客户端气泡始终恢复用户原始输入。
      const content = turn?.text ?? textOf(message.content);
      if (!content && !turn?.attachments?.length) continue;
      messages.push({
        id: turn?.userId || entry.id,
        role: "user",
        content,
        ...(turn?.attachments?.length ? { attachments: attachmentsWithHistoryImages(turn.attachments, message.content) } : {}),
      });
      continue;
    }
    if (message.role === "assistant") {
      const content = textOf(message.content);
      const notificationId = notificationIdOf(message);
      const scheduledRunId = scheduledRunIdOf(message);
      if (scheduledRunId || notificationId) {
        const id = scheduledRunId ? `scheduled-result-${scheduledRunId}` : notificationId!;
        const agendaReceipt = agendaReceiptOf(message);
        messages.push({ id, role: "assistant", content, ...(agendaReceipt ? { agendaReceipt } : {}) });
        // 通知独立于上一轮 assistant，不能合并进模型回复或沿用旧轮的 ID。
        merged = undefined;
        turn = undefined;
        continue;
      }
      const toolCalls = toolCallsOf(message);
      if (!content && !toolCalls.length) continue;
      if (merged) {
        merged.content = [merged.content, content].filter(Boolean).join("\n\n");
        merged.toolCalls = [...(merged.toolCalls || []), ...toolCalls];
      } else {
        merged = {
          id: turn?.assistantId || entry.id,
          role: "assistant",
          content,
          ...(toolCalls.length ? { toolCalls } : {}),
        };
        messages.push(merged);
      }
      continue;
    }
    if (message.role === "toolResult") {
      messages.push({
        id: "tool-" + message.toolCallId,
        role: "tool",
        content: textOf(message.content),
        toolCallId: message.toolCallId,
        ...(message.isError ? { isError: true } : {}),
      });
    }
  }
  return messages;
};

/**
 * 从同一 PI branch 投影可反馈的执行消息事实。这里只报告可验证来源：
 * 新 turn 写入 source；notification 有服务端标记；旧数据 source=null。
 */
export const projectMessageFacts = (
  branch: readonly SessionEntry[],
): MessageExecutionFact[] => {
  const omitted = new Set(
    branch
      .filter((x) => x.type === "context_edit" && x.replacement === null)
      .map((x) => (x.type === "context_edit" ? x.targetId : "")),
  );
  const facts: MessageExecutionFact[] = [];
  let turn: ConversationTurn | undefined;
  let assistantFact: MessageExecutionFact | undefined;

  const baseFact = (entry: SessionEntry, id: string, role: "user" | "assistant") => ({
    id,
    role,
    createdAt: entry.timestamp,
    source: turn?.source ?? null,
    runId: turn?.runId ?? null,
    jobId: turn?.jobId ?? null,
    notificationId: null,
    subagentId: null,
    feedbackAvailable: true,
  });

  for (const entry of branch) {
    if (entry.type === "custom" && entry.customType === TURN_ENTRY_TYPE) {
      turn = entry.data as ConversationTurn;
      assistantFact = undefined;
    }
    if (entry.type !== "message" || omitted.has(entry.id)) continue;
    const { message } = entry;
    if (message.role === "user") {
      const id = turn?.userId ?? entry.id;
      const content = turn?.text ?? textOf(message.content);
      if (content || turn?.attachments?.length) facts.push(baseFact(entry, id, "user"));
      assistantFact = undefined;
      continue;
    }
    if (message.role !== "assistant") continue;
    const notificationId = notificationIdOf(message);
    const scheduledRunId = scheduledRunIdOf(message);
    if (scheduledRunId || notificationId) {
      facts.push({
        id: scheduledRunId ? `scheduled-result-${scheduledRunId}` : notificationId!,
        role: "assistant",
        createdAt: entry.timestamp,
        source: scheduledRunId ? "job" : "notification",
        runId: scheduledRunId ?? null,
        jobId: null,
        notificationId: notificationId ?? null,
        subagentId: notificationSubagentIdOf(message) ?? null,
        feedbackAvailable: true,
      });
      turn = undefined;
      assistantFact = undefined;
      continue;
    }
    const content = textOf(message.content);
    const toolCalls = toolCallsOf(message);
    if (!content && !toolCalls.length) continue;
    if (!assistantFact) {
      assistantFact = baseFact(entry, turn?.assistantId ?? entry.id, "assistant");
      facts.push(assistantFact);
    }
  }
  return facts;
};

/**
 * 提取供 Dream 后台整理轮读取的可信对话消息与最新压缩摘要：
 * - 只保留真实用户与助手文本，排除工具结果、服务端通知及失败/中断的半截回复；
 * - 尊重 context_edit，被重试替换的旧消息不再参与整理；
 * - 同一轮的多段助手输出合并为一条，ID 与展示历史一致，确保游标稳定。
 */
export const projectDreamTranscript = (
  branch: readonly SessionEntry[],
): { messages: DreamMessage[]; summary?: string } => {
  const omitted = new Set(
    branch
      .filter((x) => x.type === "context_edit" && x.replacement === null)
      .map((x) => (x.type === "context_edit" ? x.targetId : "")),
  );
  const messages: DreamMessage[] = [];
  let summary: string | undefined;
  let turn: ConversationTurn | undefined;
  let merged: DreamMessage | undefined;

  for (const entry of branch) {
    if (entry.type === "compaction" && entry.summary.trim()) {
      summary = entry.summary.trim();
      continue;
    }
    if (entry.type === "custom" && entry.customType === TURN_ENTRY_TYPE) {
      turn = entry.data as ConversationTurn;
      merged = undefined;
      continue;
    }
    if (entry.type !== "message" || omitted.has(entry.id)) continue;
    const { message } = entry;
    if (message.role === "user") {
      const text = textOf(message.content).trim();
      if (!text) continue;
      messages.push({ id: turn?.userId || entry.id, role: "user", text });
      merged = undefined;
      continue;
    }
    if (message.role === "assistant") {
      if (notificationIdOf(message) || scheduledRunIdOf(message)) {
        merged = undefined;
        turn = undefined;
        continue;
      }
      if (message.stopReason === "error" || message.stopReason === "aborted") {
        continue;
      }
      const text = textOf(message.content).trim();
      if (!text) continue;
      if (merged) {
        merged.text = `${merged.text}\n\n${text}`;
      } else {
        merged = { id: turn?.assistantId || entry.id, role: "assistant", text };
        messages.push(merged);
      }
    }
  }
  return { messages, ...(summary ? { summary } : {}) };
};
