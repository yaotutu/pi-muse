import { capabilityList } from "../../modules/catalog.js";
import type { SubagentChatDescriptor } from "../subagents/domain/types.js";
import type { McpPromptSummary } from "../mcp/domain/types.js";
import type { DataLayout } from "../../storage/data-layout.js";
import { readResolvedProfileFile } from "../../workspace/storage/workspace-document-includes.js";
import type { MemoryService } from "../../modules/memory/domain/memory-service.js";
import type { MemoryItem } from "../../modules/memory/domain/types.js";
import { loadPrompt, renderPrompt } from "./loader.js";

export const SUBAGENTS_HEADING = "Specialized subagents";

export const buildSubagentsSystemPrompt = (
  subagents: readonly SubagentChatDescriptor[],
): string => {
  const lines = subagents.map((agent) =>
    agent.routingHint
      ? `- \`${agent.id}\` (${agent.name}): ${agent.description}\n  Routing note: ${agent.routingHint}`
      : `- \`${agent.id}\` (${agent.name}): ${agent.description}`,
  );
  return `\n${renderPrompt("agent/prompts/templates/subagents.md", {
    SUBAGENTS: lines.join("\n"),
  })}`;
};

const section = (heading: string, text: string): string =>
  text ? `\n\n## ${heading}\n${text}` : "";

export type SystemPromptOptions = {
  layout: Pick<DataLayout, "soulFile" | "userFile" | "workspaceDir"> & Partial<Pick<DataLayout, "bootstrapFile">>;
  memory: Pick<MemoryService, "renderForPrompt">;
  /** 最终模型工具名单：已经包含会话技能与可用能力过滤。 */
  allowedToolNames: readonly string[];
  assistantInstructions?: string;
  recalledMemories?: readonly MemoryItem[];
  chatSubagents?: readonly SubagentChatDescriptor[];
  mcpSummaries?: readonly McpPromptSummary[];
};

const toolSections: ReadonlyArray<{ tools: readonly string[]; promptPath: string }> = [
  { tools: ["read", "grep", "find", "ls"], promptPath: "workspace/agent/prompts/files.md" },
  { tools: ["currentTime"], promptPath: "agent/tools/prompts/current-time.md" },
  { tools: ["database"], promptPath: "agent/tools/database/prompts/database.md" },
  { tools: ["write", "edit"], promptPath: "workspace/agent/prompts/write.md" },
  { tools: ["instructions"], promptPath: "agent/instructions/prompts/instructions.md" },
  { tools: ["skills"], promptPath: "agent/skills/prompts/skills.md" },
];

const trailingToolSections = capabilityList.flatMap(({ tools }) =>
  tools?.promptPath ? [{ tools: tools.names, promptPath: tools.promptPath }] : [],
);

/** 每轮重新读取模板、profile 与显式身份；业务说明只跟随本轮实际可用工具。 */
export const buildSystemPrompt = async ({
  layout,
  memory,
  allowedToolNames,
  assistantInstructions,
  recalledMemories,
  chatSubagents,
  mcpSummaries,
}: SystemPromptOptions): Promise<string> => {
  const tools = new Set(allowedToolNames);
  const has = (...names: readonly string[]) => names.every((name) => tools.has(name));

  const capabilitySegments: string[] = [
    loadPrompt("agent/prompts/templates/base.md"),
    ...toolSections.filter((entry) => has(...entry.tools)).map((entry) => loadPrompt(entry.promptPath)),
  ];
  if (has("subagent") && chatSubagents?.length) {
    capabilitySegments.push(buildSubagentsSystemPrompt(chatSubagents).replace(/^\n/, ""));
  }
  if (mcpSummaries?.length) {
    const mcpLines = mcpSummaries.map((item) =>
      `- \`${item.name}\` (${item.toolCount} tools): ${item.summary}`,
    );
    capabilitySegments.push(
      renderPrompt("agent/mcp/prompts/mcp.md", {
        MCP_SERVERS: mcpLines.join("\n"),
      }),
    );
  }
  capabilitySegments.push(
    ...trailingToolSections.filter((entry) => has(...entry.tools)).map((entry) => loadPrompt(entry.promptPath)),
  );

  const soul = (await readResolvedProfileFile(layout.soulFile, layout.workspaceDir)).trim();
  const user = (await readResolvedProfileFile(layout.userFile, layout.workspaceDir)).trim();
  const bootstrap = !soul && !user && layout.bootstrapFile
    ? (await readResolvedProfileFile(layout.bootstrapFile, layout.workspaceDir)).trim()
    : "";

  return capabilitySegments.join("\n") +
    section("First-run onboarding (BOOTSTRAP)", bootstrap) +
    section("Your identity (SOUL)", soul) +
    section("The user (USER)", user) +
    section("Assistant instructions", assistantInstructions ?? "") +
    (await memory.renderForPrompt({ includeMemory: has("memory_search"), recalledMemories }));
};
