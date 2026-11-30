import type { AgendaReceipt } from "../../shared/agenda-receipt.js";
import type { StatusRun, SessionStatus } from "./session-status.js";
import type { MessageFeedbackSession } from "../messages/service.js";
import type { MessageExecutionFact } from "../messages/types.js";
import type {
  ConversationHistory,
  ConversationNotification,
  ConversationRecords,
  ConversationResult,
  ConversationTurn,
  ExecutionEvent,
} from "./types.js";

/**
 * 只封装既有会话树操作，不维护第二份历史或模型上下文。
 * checkpoint/restore 仅用于 prompt 未写入新 user 时保住待重试的旧历史。
 */
export type ConversationHistoryPort = {
  piSessionId: () => string;
  history: () => ConversationHistory;
  /** PI adapter 提供的可反馈消息事实；业务层不接触 SDK entry 类型。 */
  messageFacts: () => readonly MessageExecutionFact[];
  records: () => ConversationRecords;
  checkpoint: () => string | null;
  omitTurn: (runId: string) => void;
  appendTurn: (turn: ConversationTurn) => void;
  appendNotification: (notification: ConversationNotification) => void;
  appendScheduledResult: (text: string, runId: string) => void;
  appendResult: (result: ConversationResult) => void;
  restoreIfNoUser: (runId: string, checkpoint: string | null) => void;
  appendAgentStatus?: (status: SessionStatus) => void;
  sessionStatuses?: () => SessionStatus[];
};

/** 执行仍交给 pi；port 只包含协调器实际调用的操作，不重建 agent loop。 */
export type ConversationExecution = {
  prompt: (text: string, images?: readonly {
    type: "image";
    data: string;
    mimeType: string;
  }[]) => Promise<void>;
  waitForIdle: () => Promise<void>;
  abort: () => Promise<void>;
  dispose: () => void;
  syncContext: () => void;
  /** 在长会话或模型上下文接近上限时，于生成前执行上下文动态压缩。 */
  compactIfNeeded?: (customInstructions?: string) => Promise<boolean>;
  subscribe: (listener: (event: ExecutionEvent) => void) => () => void;
};
export type ConversationDependencies = {
  sessionId?: string;
  history: ConversationHistoryPort;
  beginStatus?: (input: { sessionId: string; runId: string; source: "chat" | "job"; jobId?: string; title?: string; initialRevision: number }) => StatusRun;
  /** 权威会话历史提交后的失效推送。 */
  publishHistoryChange?: (identity: { sessionId: string; piSessionId: string }) => void;
  cancelApprovals?: (sessionId: string, runId: string) => Promise<void>;
  /** 只订阅本轮真实审批的等待变化；不传载荷，也不依赖展示状态或推断文件执行成功。 */
  subscribeApprovals?: (
    sessionId: string,
    runId: string,
    listener: (change: { id: string; pending: boolean }) => void,
  ) => () => void;
  openSession: (context: {
    runId: string;
    status?: StatusRun;
    userText?: string;
    recordAgendaReceipt?: (receipt: AgendaReceipt) => void;
    recordBusinessReferences?: import("../../shared/business-reference.js").RecordBusinessReferences;
  }) => Promise<ConversationExecution>;
  /** PI 无关的消息业务层；负责 metadata/feedback 投影与独立反馈存储。 */
  messages: MessageFeedbackSession;
};
