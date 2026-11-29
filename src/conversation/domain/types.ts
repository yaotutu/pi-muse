import type { AgendaReceipt } from "../../shared/agenda-receipt.js";
import type { BusinessReference, BusinessReferenceUpdate } from "../../shared/business-reference.js";
import type {
  ConversationAttachment,
  ConversationAttachmentInput,
  ConversationPromptAttachment,
  ConversationAttachmentView,
} from "./attachments.js";
import type { MessageFeedback, ProjectedMessageMetadata } from "../messages/types.js";
import type { SessionStatus } from "./session-status.js";

/** 会话控制条目与模型消息共同存放在 pi 权威历史中。 */
export const TURN_ENTRY_TYPE = "personal-bot.turn";
export const RESULT_ENTRY_TYPE = "personal-bot.result";
export const AGENT_STATUS_ENTRY_TYPE = "pi-muse.agent-status";
export type ConversationNotificationReceipt = {
  notificationId: string;
  piSessionId: string;
  messageId: string;
};

export type ConversationNotification = { id: string; text: string; subagentId?: string; agendaReceipt?: AgendaReceipt };

export type ConversationTurn = {
  userId: string;
  text: string;
  runId: string;
  assistantId: string;
  /** 旧历史 custom entry 没有来源事实；投影时保持 null，不伪造。 */
  source?: "chat" | "job";
  jobId?: string;
  attachments?: ConversationAttachment[];
};
export type ConversationResult = {
  runId: string;
  status: "completed" | "failed" | "aborted";
  references?: BusinessReference[];
};
export type ConversationRecords = {
  turns: ConversationTurn[];
  results: Map<string, ConversationResult>;
};

/** 只描述本项目使用的历史字段；协议 SDK 的其他能力不进入业务层。 */
export type HistoryMessage =
  | {
      id: string;
      role: "user";
      content: string;
      attachments?: ConversationAttachmentView[];
    }
  | {
      id: string;
      role: "assistant";
      content: string;
      agendaReceipt?: AgendaReceipt;
      references?: BusinessReference[];
      toolCalls?: {
        id: string;
        type: "function";
        function: { name: string; arguments: string };
      }[];
    }
  | { id: string; role: "tool"; content: string; toolCallId: string; isError?: boolean };
export type ConversationHistory = HistoryMessage[];

/** 客户端只提交一条消息及读取时的历史版本，不能注入模型/工具历史。 */
export type ConversationInput = {
  sessionId?: string;
  runId: string;
  expectedRevision: string;
  message: {
    id: string;
    content: string;
    attachments?: ConversationAttachmentInput[];
  };
};

/** 领域已完成附件规范化；原始 base64 不再进入协调器与历史。 */
export type ValidatedUserMessage = {
  id: string;
  content: string;
  attachments?: ConversationPromptAttachment[];
};
export type ProjectedConversationHistory =
  Array<HistoryMessage & { metadata?: ProjectedMessageMetadata; feedback?: MessageFeedback }>;
export type ConversationSnapshot = {
  sessionId: string;
  piSessionId: string;
  messages: ProjectedConversationHistory;
  revision: string;
  lastRun: SessionStatus | null;
};
export type CancelReason = "STOPPED" | "TIMEOUT" | "SHUTDOWN";

/** pi adapter 清洗并归一化的事件，不复制 SDK 的完整事件/消息接口。 */
export type ExecutionEvent =
  | { type: "turn_start" }
  | { type: "text_delta"; delta: string }
  | { type: "tool_start"; id: string; name: string }
  | { type: "tool_delta"; id: string; name: string; delta: string }
  | { type: "tool_end"; id: string; name: string; arguments: unknown }
  | { type: "tool_result"; id: string; content: string }
  | { type: "assistant_end"; reason: string | undefined; text: string };

/** 生命周期由协调器决定，文本/工具事件的协议形状由 AG-UI adapter 决定。 */
export type ConversationEvent =
  | ExecutionEvent
  | { type: "run_started"; sessionId?: string; runId: string; assistantId: string }
  | { type: "run_finished"; sessionId?: string; runId: string }
  | { type: "run_error"; code: string; message: string }
  | { type: "agenda_receipt"; receipt: AgendaReceipt }
  | { type: "business_references"; update: BusinessReferenceUpdate }
  | { type: "history_snapshot"; messages: ConversationHistory }
  | { type: "text_end"; assistantId: string };
