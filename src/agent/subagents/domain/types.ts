import type { AgendaReceipt } from "../../../shared/agenda-receipt.js";
import type { WorkspaceIncludeDiagnostic } from "../../../shared/workspace-includes.js";
import type { HabitItem } from "../../../modules/habits/domain/types.js";
import type { McpSubagentSelectionResponse } from "../../mcp/domain/types.js";

/** Subagent 唯一标识格式：小写字母开头，兼作聊天路由目标、通知归属与 HTTP 路径参数。 */
export const SUBAGENT_ID_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/;

/** 领域显式指令上限，与 HTTP 偏好契约一致。 */
export const SUBAGENT_INSTRUCTIONS_MAX_LENGTH = 20_000;

export type SubagentTrigger = "chat" | "background";

export type SubagentPromptSection = {
  /** 提示词片段标识（如 chat / realtime / archive / briefing / screening / consolidate）。 */
  key: string;
  /** 面向展示的中文标题。 */
  label: string;
  /** 适用的触发模式。 */
  trigger: SubagentTrigger;
  /** 提示词来源：builtin=仓库内置静态提示词；workspace=用户可编辑工作区文档。 */
  source: "builtin" | "workspace";
  /** 仓库内相对路径或来源说明。 */
  sourcePath: string;
  /** 是否可通过现有或未来 API 编辑。 */
  editable: boolean;
  /** 提示词原文。 */
  content: string;
};

export type SubagentToolSpec = {
  name: string;
  description: string;
  triggers: readonly SubagentTrigger[];
  requiresApproval?: boolean;
};

export type SubagentSkillSpec = {
  name: string;
  description: string;
};

export type SubagentMcpSpec = {
  name: string;
  description?: string;
  transport?: string;
};

export type SubagentExecutionPolicy = {
  /** 永远为 true：纯函数语义，无跨次聊天上下文，仅单次执行周期内拥有独立内存会话记录。 */
  stateless: true;
  /** 是否允许在 parallel 并发模式中运行（如 browser 独占共享 Chrome 为 false）。 */
  parallelAllowed: boolean;
};

export type SubagentInstructionsSnapshot = {
  path: string;
  instructions: string;
  includes?: WorkspaceIncludeDiagnostic[];
  habits: HabitItem[];
  unconsolidatedFeedbackCount?: number;
};

export type SubagentEditability = {
  enabled: "editable" | "readonly";
  systemPrompts: "readonly";
  userInstructions: "editable" | "none";
  tools: "readonly";
  skills: "readonly";
  mcp: "editable" | "readonly";
};

export type SubagentSettingsRepository = {
  load: () => Promise<Record<string, boolean>>;
  save: (enabled: Record<string, boolean>) => Promise<void>;
};

export type SubagentMcpPort = {
  describeSubagentSelection: (subagentId: string) => Promise<McpSubagentSelectionResponse>;
  updateSubagentServers: (subagentId: string, servers: readonly string[]) => Promise<McpSubagentSelectionResponse>;
};

export type SubagentMcpSelection = McpSubagentSelectionResponse & {
  editable: boolean;
};

export type SubagentSummary = {
  id: string;
  name: string;
  description: string;
  /** 由该 Subagent 自己维护的「给主聊天的路由注意事项」，主聊天自动提取拼接；无则 null。 */
  routingHint: string | null;
  triggers: readonly SubagentTrigger[];
  enabled: boolean;
  executionPolicy: SubagentExecutionPolicy;
  hasUserInstructions: boolean;
  capabilities: {
    tools: readonly SubagentToolSpec[];
    skills: readonly SubagentSkillSpec[];
    mcp: readonly SubagentMcpSpec[];
  };
  editability: SubagentEditability;
};

export type SubagentDetail = SubagentSummary & {
  prompts: readonly SubagentPromptSection[];
  userInstructions: SubagentInstructionsSnapshot | null;
};

export type SubagentChatDescriptor = {
  id: string;
  name: string;
  description: string;
  routingHint?: string;
  parallelAllowed: boolean;
};

export type SubagentChatRunResult = {
  agent: string;
  task: string;
  output: string;
  isError?: boolean;
};

/**
 * 主聊天路由调用 Subagent 时透传的运行时上下文。
 * 只用于单次执行周期的取消、活动/状态观测与审批绑定，不传递父会话聊天历史。
 */
export type SubagentChatRunContext = {
  sessionId: string;
  runId?: string;
  subagentId: string;
  parentToolCallId?: string;
  signal?: AbortSignal;
  onProgress?: (text: string) => void;
  recordAgendaReceipt?: (receipt: AgendaReceipt) => void;
  recordBusinessReferences?: import("../../../shared/business-reference.js").RecordBusinessReferences;
  /** 由 session-factory 绑定的版本校验人工审批写入器，仅在聊天路由态下提供。 */
  writeWorkspaceFile?: (
    path: string,
    content: string,
    toolCallId: string,
    signal: AbortSignal | undefined,
    toolContext: unknown,
  ) => Promise<{ isError?: boolean; text?: string }>;
  /** 可选的活动与状态观察器（由 adapter 侧按当前运行实例构造）。 */
  subscribers?: readonly unknown[];
};

export type SubagentRegistration = {
  id: string;
  name: string;
  description: string;
  routingHint?: string;
  triggers: readonly SubagentTrigger[];
  /** 未保存覆盖配置时的默认启停状态（缺省为 true；短信助手默认 false，随首次启用短信同步自动开启）。 */
  defaultEnabled?: boolean;
  /** 可选能力可用性检查（例如 browser 是否已启用真实浏览器驱动；不可用时不允许开启）。 */
  isAvailable?: () => Promise<boolean> | boolean;
  /** 统一启停状态变更后的副作用钩子（如同步领域设置或中止在途任务）。 */
  onEnabledChanged?: (enabled: boolean) => Promise<void> | void;
  executionPolicy: SubagentExecutionPolicy;
  prompts: () => Promise<readonly SubagentPromptSection[]> | readonly SubagentPromptSection[];
  tools: readonly SubagentToolSpec[];
  skills: readonly SubagentSkillSpec[];
  mcp: readonly SubagentMcpSpec[];
  /** 固定工具集的角色不接受 MCP 绑定。 */
  mcpBinding?: false;
  userInstructions?: {
    path: string;
    read: () => Promise<Omit<SubagentInstructionsSnapshot, "path">>;
  };
  /** 仅当 triggers 包含 "chat" 时提供：以纯函数方式在独立内存会话中执行主聊天路由任务。 */
  runChatTask?: (task: string, ctx: SubagentChatRunContext) => Promise<SubagentChatRunResult>;
};
