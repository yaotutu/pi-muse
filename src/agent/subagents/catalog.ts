import { capabilityList } from "../../modules/catalog.js";
import type { AgendaSubagentDeps } from "../../modules/agenda/index.js";
import type { HealthSubagentDeps } from "../../modules/health/index.js";
import type { BrowserSubagentDeps } from "../../modules/browser/index.js";
import type { SmsSubagentDeps } from "../../modules/information/index.js";
import type { SubagentRegistration } from "./domain/types.js";

export type BuiltinSubagentsDeps = SmsSubagentDeps & BrowserSubagentDeps & AgendaSubagentDeps & HealthSubagentDeps;

/** 显式汇总专职角色，各角色的实现由所属模块维护。 */
export const createBuiltinSubagents = (deps: BuiltinSubagentsDeps): SubagentRegistration[] =>
  capabilityList.flatMap(({ subagent }) => subagent ? [subagent(deps)] : []);
