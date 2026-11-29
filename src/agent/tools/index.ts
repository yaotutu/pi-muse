import { capabilityList } from "../../modules/catalog.js";
import type { MemoryService } from "../../modules/memory/domain/memory-service.js";
import type { JobService } from "../../modules/jobs/domain/job-service.js";
import type { GoalService } from "../../modules/goals/domain/goal-service.js";
import type { ActionService } from "../../approvals/domain/action-service.js";
import type { MonitorService } from "../../modules/monitors/domain/monitor-service.js";
import type { WebService } from "../../modules/web/domain/types.js";
import type { WeatherService } from "../../modules/weather/domain/types.js";
import type { BrowserService } from "../../modules/browser/domain/browser-service.js";
import type { DataLayout } from "../../storage/data-layout.js";
import { currentTimeTool } from "./current-time.js";
import { createFileTools } from "../../workspace/agent/files.js";
import type { ReadOnlyFile } from "../../workspace/agent/path-guard.js";
import { createWritableFileTools, type RunApprovalObserver } from "../../workspace/agent/files-writable.js";
import { createSkillsTool } from "../skills/skills.js";
import { instructionsTool } from "../instructions/instructions.js";
import { SUBAGENT_TOOL_NAME } from "../subagents/delegation/extension.js";
import type { WorkspaceCommitQueue } from "../../workspace/storage/file-commit-queue.js";
import type { DatabaseService } from "./database/domain/database-service.js";
import { databaseTool } from "./database/database.js";

export type ToolDependencies = {
  root: string;
  sessionId?: string;
  runId?: string;
  memory: MemoryService;
  jobs: JobService;
  isSubagent?: boolean;
  subagentId?: string;
  approvalObserver?: RunApprovalObserver;
  skillsService?: import("../skills/domain/service.js").SkillsService;
  writableEnabled?: boolean;
  goals?: GoalService;
  recordBusinessReferences?: import("../../shared/business-reference.js").RecordBusinessReferences;
  actions?: ActionService;
  actionTimeoutMs?: number;
  monitors?: MonitorService;
  web?: WebService;
  weather?: WeatherService;
  browser?: BrowserService;
  layout?: DataLayout;
  database?: Pick<DatabaseService, "execute">;
  readOnlyFiles?: readonly ReadOnlyFile[];
  workspaceCommits?: WorkspaceCommitQueue;
};

/**
 * 显式注册组是唯一的能力声明：名称校验与运行时装配均从这里派生。
 * 可选能力未启用时仍允许预先配置展示策略；不为查工具名创建服务/假依赖。
 * names 同时作为装配断言，防止工具内部改名后配置悄悄失效。
 */
// 子会话只执行主 Agent 委派的工作，不再创建周期任务或继续扩张委派链。
const isSubagent = (deps: ToolDependencies) => deps.isSubagent === true;

// 技能到内置工具的映射表：用于根据技能开关裁剪工具
export const skillToToolsMap: Record<string, readonly string[]> = {
  write: ["write", "edit"],
  "skill-creator": ["skills"],
  ...Object.fromEntries(capabilityList.flatMap(({ tools }) => tools?.skill ? [[tools.skill.name, tools.names]] : [])),
};

const writableTools = (deps: ToolDependencies) =>
  deps.writableEnabled !== false
    ? createWritableFileTools(
      deps.root,
      { sessionId: deps.sessionId, runId: deps.runId, subagentId: deps.subagentId },
      deps.layout?.workspaceDir,
      deps.workspaceCommits,
    )
    : [];

// 保持模型请求的工具顺序；新增工具默认追加。
const registrations = [
  ...capabilityList.flatMap(({ tools }) => tools ? [tools] : []),
  { order: 10, names: ["currentTime"], create: (_deps: ToolDependencies) => [currentTimeTool] },
  { order: 20, names: ["database"], create: (deps: ToolDependencies) => deps.database ? [databaseTool(deps.database)] : [] },
  { order: 30, names: ["instructions"], create: (deps: ToolDependencies) => isSubagent(deps) || !deps.layout
    ? [] : [instructionsTool(deps.layout, writableTools(deps)[0]?.execute)] },
  { order: 80, names: ["read", "grep", "find", "ls"], create: (deps: ToolDependencies) => createFileTools(deps.root, { boundaryDir: deps.layout?.workspaceDir, readOnlyFiles: deps.readOnlyFiles }) },
  // 写文件默认开启，工作区内直接落盘；config tools.writable=false 可整体关闭。
  {
    order: 90,
    names: ["write", "edit"],
    create: (deps: ToolDependencies) =>
      [...writableTools(deps)],
  },
  {
    order: 100,
    names: ["skills"],
    create: (deps: ToolDependencies) => deps.skillsService && deps.actions && deps.layout
      ? [createSkillsTool({
        layout: deps.layout,
        skills: deps.skillsService,
        actions: deps.actions,
        timeoutMs: deps.actionTimeoutMs ?? 86_400_000,
        saveEnabled: deps.writableEnabled !== false,
        sessionId: deps.sessionId,
        runId: deps.runId,
        subagentId: deps.subagentId,
        observation: deps.approvalObserver,
      })]
      : [],
  },
].sort((left, right) => (left.order ?? 1000) - (right.order ?? 1000));

export const registeredToolNames: readonly string[] = [...registrations.flatMap((group) => group.names), SUBAGENT_TOOL_NAME];

if (new Set(registeredToolNames).size !== registeredToolNames.length) {
  const duplicate = registeredToolNames.find((name, index) => registeredToolNames.indexOf(name) !== index);
  throw new Error(`Duplicate Agent tool registration: ${duplicate}`);
}

/** session factory 的执行 allowlist 仍只从实际创建的工具生成，不使用静态名称列表。 */
export const createTools = (deps: ToolDependencies) =>
  registrations.flatMap((group) => {
    const tools = group.create(deps);
    if (tools.length && JSON.stringify(tools.map((tool) => tool.name)) !== JSON.stringify(group.names))
      throw new Error(`Tool registration does not match definitions: ${group.names.join(", ")}`);
    return tools;
  });
