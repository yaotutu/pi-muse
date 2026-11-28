import * as habits from "./habits-contract.js";
import { errorResponse } from "../../../http/contracts/schemas.js";
import type { EndpointSpec } from "../../../http/contracts/endpoint-spec.js";

export const habitsEndpoints: EndpointSpec[] = [
  // ---- 通用用户行为习惯归纳与管理（Habits）----
  {
    operationId: "listHabitSubagents",
    method: "get", path: "/api/habits", tag: "习惯", summary: "列出所有已注册的行为习惯 Subagent",
    hint: "返回全部受通用习惯引擎管理的专职 Subagent 清单（如 sms）及各自习惯条数、未消化反馈计数与最近一次归纳状态，无需客户端硬编码列表。",
    auth: true, response: habits.habitSubagentsListResponse,
    errorResponses: {
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "getHabitSubagentOverview",
    method: "get", path: "/api/habits/:subagentId", tag: "习惯", summary: "读取指定 Subagent 的行为习惯列表、待归纳样本与归纳状态",
    hint: "返回该 Subagent（如 sms）的名称与说明、已持久化生效的长短期行为习惯条目（habits，最多 50 条）、未消化反馈计数（unconsolidatedCount）与近期去重待归纳样本明细（pendingSignals，按最新倒序最多 20 条）、自动归纳阈值（autoThreshold=5）、定期归纳周期（intervalMs=7200000）、当前已提交游标 cursorSeq 及最近一次归纳统计。未注册 Subagent 返回 404，非法 subagentId 返回 400。",
    auth: true, response: habits.habitSubagentOverviewResponse,
    errorResponses: {
      400: { description: "非法 subagentId 标识", schema: errorResponse },
      404: { description: "未注册该 Subagent", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "createHabit",
    method: "post", path: "/api/habits/:subagentId", tag: "习惯", summary: "手动新增一条 Subagent 行为习惯",
    hint: "向指定 Subagent 手动新增一条行为习惯规范（source=manual，text 为 1–300 字符有效文本），立即在下一次筛选/分析时作为 Consolidated User Habits 生效，不修改工作区 AGENTS.md。每个 Subagent 上限 50 条，超限返回 409 LIMIT_EXCEEDED。",
    auth: true, request: habits.createHabitRequestSchema, response: habits.habitItemResponse,
    errorResponses: {
      400: { description: "非法 subagentId 或空/超长/含控制字符的习惯文本", schema: errorResponse },
      404: { description: "未注册该 Subagent", schema: errorResponse },
      409: { description: "已达到每个 Subagent 50 条上限（LIMIT_EXCEEDED）", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "updateHabit",
    method: "patch", path: "/api/habits/:subagentId/:habitId", tag: "习惯", summary: "修改单条行为习惯文本",
    hint: "修改指定 ID 习惯条目的正文并保留其手工编辑版本，立即在下次模型调用时生效。Subagent 或条目不存在返回 404。",
    auth: true, request: habits.updateHabitRequestSchema, response: habits.habitItemResponse,
    errorResponses: {
      400: { description: "非法 subagentId、habitId 或文本", schema: errorResponse },
      404: { description: "Subagent 或习惯条目不存在", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "deleteHabit",
    method: "delete", path: "/api/habits/:subagentId/:habitId", tag: "习惯", summary: "删除单条行为习惯",
    hint: "按 habitId 精确删除指定行为习惯，立即从后续模型提示词移除。Subagent 或条目不存在返回 404。",
    auth: true, response: habits.deleteHabitResponse,
    errorResponses: {
      400: { description: "非法 subagentId 或 habitId", schema: errorResponse },
      404: { description: "Subagent 或习惯条目不存在", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "consolidateHabits",
    method: "post", path: "/api/habits/:subagentId/consolidate", tag: "习惯", summary: "立即触发指定 Subagent 的反馈习惯归纳",
    hint: "请求须为有效 JSON 空对象 {}。按消费游标顺序批量消费该 Subagent 尚未消化的用户反馈热缓冲，调用受限子代理提炼或微调习惯条文（add/edit/delete）；每批仅在模型成功并完成检验后才原子推进 cursorSeq 与清理已消化信号，模型失败/取消绝不丢失原始反馈。同 Subagent 正在归纳返回 409 BUSY。",
    auth: true, request: habits.consolidateHabitsRequestSchema, response: habits.habitSubagentOverviewResponse,
    errorResponses: {
      400: { description: "非法 JSON 或非空对象，或非法 subagentId", schema: errorResponse },
      404: { description: "未注册该 Subagent", schema: errorResponse },
      409: { description: "同 Subagent 已有归纳正在运行（BUSY）", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
];
