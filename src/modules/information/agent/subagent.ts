import { defineTool, type AgentToolResult, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { SUBAGENT_INSTRUCTIONS_MAX_LENGTH, type SubagentChatRunContext, type SubagentRegistration } from "../../../agent/subagents/domain/types.js";
import { builtinSection, runStatelessChatSubagent, type ChatSubagentDeps } from "../../../agent/subagents/chat.js";
import { loadPrompt } from "../../../agent/prompts/loader.js";
import { currentTimeTool } from "../../../agent/tools/current-time.js";
import { managedWorkspaceTexts } from "../../../workspace/storage/managed-text.js";
import { InformationError } from "../domain/errors.js";
import type { InformationService } from "../domain/service.js";
import { SUBMIT_INFORMATION_BRIEFING_TOOL_NAME, SUBMIT_INFORMATION_RESULT_TOOL_NAME } from "./information-runner.js";

export type SmsSubagentDeps = ChatSubagentDeps & {
  information: Pick<InformationService, "getPreferences" | "query">;
  onSmsEnabledChanged?: (enabled: boolean) => Promise<void> | void;
};

type DomainQueryInput = {
  action: "overview" | "items" | "item" | "runs" | "run";
  status?: string;
  limit?: number;
  cursor?: string;
  itemId?: string;
  runId?: string;
};

const queryParameters = Type.Object(
  {
    action: Type.Union([
      Type.Literal("overview"),
      Type.Literal("items"),
      Type.Literal("item"),
      Type.Literal("runs"),
      Type.Literal("run"),
    ]),
    status: Type.Optional(Type.String()),
    limit: Type.Optional(Type.Number()),
    cursor: Type.Optional(Type.String()),
    itemId: Type.Optional(Type.String()),
    runId: Type.Optional(Type.String()),
  },
  { additionalProperties: false },
);

const updateInstructionsParameters = Type.Object(
  {
    instructions: Type.String({
      description: "Complete merged explicit user instructions text (preserving YAML frontmatter include: unless asked to modify it).",
    }),
    reason: Type.Optional(Type.String({ description: "Brief explanation for why the instructions are being updated." })),
  },
  { additionalProperties: false },
);

const rejected = (text: string): AgentToolResult<{ denied: true }> => ({
  content: [{ type: "text", text }],
  details: { denied: true },
  isError: true,
});

const createDomainChatTools = (options: {
  prefix: "sms";
  instructionsPath: string;
  readPreferences: () => Promise<{
    instructions: string;
    includes?: unknown[];
    habits: unknown[];
    unconsolidatedFeedbackCount?: number;
  }>;
  query: (input: DomainQueryInput) => Promise<Record<string, unknown>>;
  ctx: SubagentChatRunContext;
}): ToolDefinition[] => {
  const { prefix, instructionsPath, readPreferences, query, ctx } = options;

  const queryTool = defineTool({
    name: `${prefix}_query`,
    label: `${prefix.toUpperCase()} Query`,
    description: `Read-only inspection of ${prefix} overview, items/articles, single item, or processing runs.`,
    parameters: queryParameters,
    execute: async (_toolCallId, params) => {
      try {
        const limit = params.limit === undefined ? undefined : Math.floor(params.limit);
        if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1 || limit > 100)) {
          return rejected("limit must be an integer from 1 to 100.");
        }
        const result = await query({
          ...params,
          ...(limit !== undefined ? { limit } : {}),
        });
        return {
          content: [{ type: "text", text: JSON.stringify(result) }],
          details: result,
        };
      } catch (error) {
        if (error instanceof InformationError && error.code !== "SHUTDOWN") {
          return rejected(error.message);
        }
        throw error;
      }
    },
  });

  const getInstructionsTool = defineTool({
    name: `${prefix}_get_instructions`,
    label: `${prefix.toUpperCase()} Get Instructions`,
    description: `Read current explicit user instructions (${instructionsPath}), include diagnostics, consolidated habits, and unconsolidated feedback count.`,
    parameters: Type.Object({}, { additionalProperties: false }),
    execute: async () => {
      const snapshot = await readPreferences();
      return {
        content: [{ type: "text", text: JSON.stringify(snapshot) }],
        details: snapshot,
      };
    },
  });

  const updateInstructionsTool = defineTool({
    name: `${prefix}_update_instructions`,
    label: `${prefix.toUpperCase()} Update Instructions`,
    description: `Save complete merged user instructions directly to ${instructionsPath}.`,
    parameters: updateInstructionsParameters,
    execute: async (toolCallId, params, signal, _onUpdate, toolContext) => {
      if (typeof params.instructions !== "string" || params.instructions.length > SUBAGENT_INSTRUCTIONS_MAX_LENGTH) {
        return rejected(`instructions must be a string of at most ${SUBAGENT_INSTRUCTIONS_MAX_LENGTH} characters`);
      }
      if (!ctx.writeWorkspaceFile) {
        return rejected("Workspace instruction writing is unavailable.");
      }
      signal?.throwIfAborted();
      const current = await readPreferences();
      signal?.throwIfAborted();
      if (current.instructions === params.instructions) {
        return {
          content: [{ type: "text", text: "Domain instructions are unchanged." }],
          details: { updated: false },
        };
      }
      const saved = await ctx.writeWorkspaceFile(
        instructionsPath,
        params.instructions,
        toolCallId,
        signal,
        toolContext,
      );
      if (saved.isError) {
        return rejected(
          saved.text || "Failed to save domain instructions.",
        );
      }
      const result = { subagentId: prefix, path: instructionsPath, instructions: params.instructions, updated: true };
      return {
        content: [{ type: "text", text: JSON.stringify(result) }],
        details: result,
      };
    },
  });

  return [queryTool, getInstructionsTool, updateInstructionsTool, currentTimeTool];
};

export const createSmsSubagent = (deps: SmsSubagentDeps): SubagentRegistration => ({
  id: "sms",
  name: "短信助手",
  description: "处理手机短信与外部信息的查询、筛选过滤、提醒与静默偏好规则（subagents/sms/AGENTS.md）管理。",
  routingHint:
    "Route any SMS/information record query or SMS filtering/alert/ignore preference to `sms`. " +
    "Never store SMS filtering preferences only in global `memory` or `assistant/AGENTS.md`, because background SMS screening does not read them.",
  triggers: ["chat", "background"],
  defaultEnabled: false,
  onEnabledChanged: deps.onSmsEnabledChanged,
  executionPolicy: { stateless: true, parallelAllowed: true },
  prompts: () => [
    builtinSection("chat", "聊天路由任务提示词", "chat", "modules/information/agent/prompts/subagent.md"),
    builtinSection("realtime", "实时短信筛选提示词", "background", "modules/information/agent/prompts/realtime.md"),
    builtinSection("archive", "归档短信批处理提示词", "background", "modules/information/agent/prompts/archive.md"),
    builtinSection("briefing", "归档简报汇总提示词", "background", "modules/information/agent/prompts/briefing.md"),
  ],
  tools: [
    { name: "sms_query", description: "只读查询短信概览、条目、单条详情与筛选运行记录", triggers: ["chat"] },
    { name: "sms_get_instructions", description: "读取短信显式指令、include 诊断与已归纳习惯", triggers: ["chat"] },
    { name: "sms_update_instructions", description: "合并后的短信指令通过工作区路径与版本校验后直接保存", triggers: ["chat"], requiresApproval: false },
    { name: "currentTime", description: "读取服务端当前时间与时区", triggers: ["chat"] },
    { name: SUBMIT_INFORMATION_RESULT_TOOL_NAME, description: "提交结构化短信筛选决策、通知与习惯更新", triggers: ["background"] },
    { name: SUBMIT_INFORMATION_BRIEFING_TOOL_NAME, description: "提交归档短信简报", triggers: ["background"] },
  ],
  skills: [],
  mcp: [],
  userInstructions: {
    path: managedWorkspaceTexts.smsInstructions,
    read: () => deps.information.getPreferences(),
  },
  runChatTask: async (task, ctx) =>
    runStatelessChatSubagent(deps, {
      id: "sms",
      systemPrompt: loadPrompt("modules/information/agent/prompts/subagent.md"),
      tools: createDomainChatTools({
        prefix: "sms",
        instructionsPath: managedWorkspaceTexts.smsInstructions,
        readPreferences: () => deps.information.getPreferences(),
        query: (input) => deps.information.query(input),
        ctx,
      }),
      task,
      ctx,
    }),
});
