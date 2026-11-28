import { builtinSection } from "../../../agent/subagents/chat.js";
import type { SubagentRegistration } from "../../../agent/subagents/domain/types.js";
import { SUBMIT_HABIT_UPDATES_TOOL_NAME } from "./habit-runner.js";

export const createHabitsSubagent = (): SubagentRegistration => ({
  id: "habits",
  name: "习惯归纳助手",
  description: "后台定期分析各领域未消化用户反馈样本，结合显式指令增量归纳长期行为习惯。",
  triggers: ["background"],
  defaultEnabled: true,
  executionPolicy: { stateless: true, parallelAllowed: true },
  prompts: () => [
    builtinSection("consolidate", "行为习惯归纳提示词", "background", "modules/habits/agent/prompts/consolidate.md"),
  ],
  tools: [
    { name: SUBMIT_HABIT_UPDATES_TOOL_NAME, description: "提交增量习惯变更（add/edit/delete）", triggers: ["background"] },
  ],
  skills: [],
  mcp: [],
});
