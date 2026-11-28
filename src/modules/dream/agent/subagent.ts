import { builtinSection } from "../../../agent/subagents/chat.js";
import type { SubagentRegistration } from "../../../agent/subagents/domain/types.js";
import { PROPOSE_NOTES_TOOL_NAME } from "./dream-runner.js";

export const createDreamSubagent = (): SubagentRegistration => ({
  id: "dream",
  name: "记忆整理助手",
  description: "后台定期整理主会话增量消息，提炼长期记忆与用户画像变更提案。",
  triggers: ["background"],
  defaultEnabled: true,
  executionPolicy: { stateless: true, parallelAllowed: false },
  prompts: () => [
    builtinSection("consolidate", "记忆整理主提示词", "background", "modules/dream/agent/prompts/consolidate.md"),
    builtinSection("hard-rules", "记忆整理硬规则", "background", "modules/dream/agent/prompts/hard-rules.md"),
  ],
  tools: [
    { name: PROPOSE_NOTES_TOOL_NAME, description: "提交结构化笔记变更建议（USER/SOUL/INSTRUCTIONS/MEMORY/pending）", triggers: ["background"] },
  ],
  skills: [],
  mcp: [],
});
