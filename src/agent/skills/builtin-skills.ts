import { resolve } from "node:path";
import { capabilityList } from "../../modules/catalog.js";

// 显式列出内置技能。源码与构建产物采用同一目录结构。
export const builtinSkillsRoot = resolve(import.meta.dirname, "../..");
export const builtinSkillDirectories = [
  ...capabilityList.flatMap(({ tools }) => tools?.skill ? [tools.skill.directory] : []),
  "agent/skills/skills/skill-creator",
  "workspace/agent/skills/write",
].map((path) => resolve(builtinSkillsRoot, path));

export const builtinSkillsDefaultsFile = resolve(import.meta.dirname, "defaults.json");
