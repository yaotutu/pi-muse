import { dreamPendingConflictResponse, resolveDreamPendingSchema, updateDreamSchema, dreamOverviewResponse } from "./schemas.js";
import type { EndpointSpec } from "../../../http/contracts/endpoint-spec.js";

export const dreamActionEndpoints: EndpointSpec[] = [
  { operationId: "runDream", method: "post", path: "/api/dream/run", tag: "记忆", summary: "立即执行全局记忆整理", auth: true, response: dreamOverviewResponse, hint: "全局单执行槽，逐会话整理；忙时 409，不自动重试。" },
  { operationId: "resolveDreamPending", method: "post", path: "/api/dream/pending/:pendingId", tag: "记忆", summary: "处理全局待决建议", auth: true, request: resolveDreamPendingSchema, response: dreamOverviewResponse, hint: "明确应用或忽略；instructions 写入共享助手指令；来源会话仅用于溯源。memoryChange 固定作用于原记忆，条目缺失或版本不符返回 409 并保留建议。", errorResponses: {
    409: { description: "原记忆缺失或版本不符（stale_memory），或其他写入冲突（conflict）", schema: dreamPendingConflictResponse },
  } },
];

export const dreamSettingsEndpoints: EndpointSpec[] = [
  {
    operationId: "getGlobalDream",
    method: "get", path: "/api/dream", tag: "记忆", summary: "读取 Dream 后台记忆整理全局概览",
    hint: "返回 Dream 启用开关、固定 2 小时周期、当前是否有整理轮在运行，以及所有已知会话的 Dream 状态与待决建议汇总；系统整理提示词统一托管在服务端仓库 src/modules/dream/agent/prompts/。",
    auth: true, response: dreamOverviewResponse,
  },
  {
    operationId: "updateGlobalDream",
    method: "put", path: "/api/dream", tag: "记忆", summary: "更新 Dream 后台整理开关",
    hint: "保存全局 Dream 后台自动整理开关 enabled；系统整理提示词由服务端仓库 src/modules/dream/agent/prompts/ 统一维护，不再支持运行时覆盖。",
    auth: true, request: updateDreamSchema, response: dreamOverviewResponse,
  },
];
