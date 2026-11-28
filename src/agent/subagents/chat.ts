import type { AgentSessionEvent, ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { McpService } from "../mcp/domain/types.js";
import { createMcpTools } from "../mcp/mcp.js";
import { loadPrompt } from "../prompts/loader.js";
import type { SubagentChatRunContext, SubagentChatRunResult, SubagentPromptSection } from "./domain/types.js";
import { runSubagent, type SubagentRuntimeDeps } from "./runner.js";

export type ChatSubagentDeps = SubagentRuntimeDeps & {
  mcp?: Pick<McpService, "getSubagentAllowedServers" | "getActiveTools" | "getPromptSummaries">;
};

export const runStatelessChatSubagent = async (
  deps: ChatSubagentDeps,
  options: {
    id: string;
    systemPrompt: string;
    tools: readonly ToolDefinition[];
    task: string;
    ctx: SubagentChatRunContext;
  },
): Promise<SubagentChatRunResult> => {
  const { ctx } = options;
  let systemPrompt = options.systemPrompt;
  const tools = [...options.tools];
  if (deps.mcp) {
    const allowedServers = await deps.mcp.getSubagentAllowedServers(options.id);
    if (allowedServers.size > 0) {
      const usedNames = new Set(tools.map((tool) => tool.name));
      const activeMcpTools = (await deps.mcp.getActiveTools({ allowedServers }))
        .filter((tool) => !usedNames.has(tool.exposedName));
      if (activeMcpTools.length > 0) {
        tools.push(...createMcpTools(activeMcpTools));
      }
      const summaries = deps.mcp.getPromptSummaries({ allowedServers });
      if (summaries.length > 0) {
        const list = summaries.map((s) => `- ${s.name} (${s.toolCount} tools): ${s.summary}`).join("\n");
        systemPrompt = `${systemPrompt}\n\n${loadPrompt("agent/mcp/prompts/mcp.md").replace("{{MCP_SERVERS}}", list).trim()}`;
      }
    }
  }
  const run = await runSubagent(deps, {
    cwd: deps.layout.workspaceDir,
    systemPrompt,
    prompt: `Task: ${options.task}`,
    tools,
    compaction: true,
    timeoutMs: null,
    signal: ctx.signal,
    trace: {
      sessionId: ctx.sessionId,
      kind: "subagent",
      extra: { parentSessionId: ctx.sessionId, role: options.id },
    },
    subscribers: ctx.subscribers as readonly ((event: AgentSessionEvent) => void)[] | undefined,
    onEvent: (event) => {
      if (event.type === "tool_execution_start" || event.type === "message_end") {
        ctx.onProgress?.(`Subagent ${options.id} is working`);
      }
    },
  });

  if (!run.ok && run.error === "CANCELLED") {
    ctx.signal?.throwIfAborted();
    return { agent: options.id, task: options.task, output: "Subagent execution failed", isError: true };
  }
  const failed = !run.ok;
  return {
    agent: options.id,
    task: options.task,
    output: failed ? "Subagent execution failed" : run.text || "(no output)",
    isError: failed,
  };
};

export const builtinSection = (
  key: string,
  label: string,
  trigger: "chat" | "background",
  promptPath: string,
): SubagentPromptSection => ({
  key,
  label,
  trigger,
  source: "builtin",
  sourcePath: `src/${promptPath}`,
  editable: false,
  content: loadPrompt(promptPath),
});
