import * as information from "./information-contract.js";
import { errorResponse } from "../../../http/contracts/schemas.js";
import type { EndpointSpec } from "../../../http/contracts/endpoint-spec.js";

export const informationEndpoints: EndpointSpec[] = [
  // ---- 信息后台（SMS）----
  {
    operationId: "getInformationSettings",
    method: "get", path: "/api/information/settings", tag: "信息后台", summary: "读取信息后台设置",
    hint: "只读查询全局短信/信息后台设置；默认 enabled=false、batchWindowSeconds=15。",
    auth: true, response: information.informationSettingsResponse,
    errorResponses: {
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "updateInformationSettings",
    method: "put", path: "/api/information/settings", tag: "信息后台", summary: "保存信息后台设置",
    hint: "整份替换 enabled 与 batchWindowSeconds（0–3600；0 表示下一调度周期立即处理）。短信子 Agent 使用独立指令 instructions（subagents/sms/AGENTS.md）与通用习惯模块 /api/habits/sms，不写入主会话 assistant/AGENTS.md。禁用时拒绝实时接入与 runNow 并取消在途轮，未处理队列保留；最后保存生效。",
    auth: true, request: information.informationSettingsRequestSchema, response: information.informationSettingsResponse,
    errorResponses: {
      400: { description: "非法请求或窗口范围", schema: errorResponse },
      409: { description: "会话正在重置或后台忙", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "getInformationPreferences",
    method: "get", path: "/api/information/preferences", tag: "信息后台", summary: "读取信息指令、include 诊断与已归纳习惯",
    hint: "返回用户主动编写的领域指令 instructions 原文（subagents/sms/AGENTS.md）、顶部 YAML frontmatter `include:` 引用诊断 includes（loaded/missing/invalid/cycle/depth_exceeded/truncated/empty）、通用习惯引擎沉淀的行为习惯清单 habits 及未消化反馈计数 unconsolidatedFeedbackCount；待归纳反馈样本明细统一通过 GET /api/habits/sms 查看。",
    auth: true, response: information.informationPreferencesResponse,
    errorResponses: {
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "updateInformationPreferences",
    method: "put", path: "/api/information/preferences", tag: "信息后台", summary: "保存信息领域指令",
    hint: "保存用户指令 instructions 原文（最多 20000 字符；空串清空；保留顶部 YAML frontmatter `include:` 引用并返回最新 includes 诊断）到 subagents/sms/AGENTS.md，最后保存生效，不写主会话 assistant/AGENTS.md；也可通过主对话路由至 sms subagent 修改。",
    auth: true, request: information.informationPreferencesRequestSchema, response: information.informationPreferencesResponse,
    errorResponses: {
      400: { description: "非法请求或超长 instructions", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "createInformationItems",
    method: "post", path: "/api/information/items", tag: "信息后台", summary: "接入日常实时信息（单周期队列）",
    hint: "提交 1–100 条日常实时信息到 queue=realtime；若短信助手此前处于未启用状态，首次收到信息会自动开启短信助手。source+externalId 同内容幂等回读，不同内容返回 409 CONFLICT 且不覆盖原文。",
    auth: true, request: information.informationIngestRequestSchema, response: information.informationIngestResponse,
    errorResponses: {
      400: { description: "整批或任一条目非法；不会提交任何条目", schema: errorResponse },
      409: { description: "同 key 不同内容冲突或已暂停", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "ingestArchiveInformationItems",
    method: "post", path: "/api/information/archive/items", tag: "信息后台", summary: "导入历史归档信息（专用归档队列）",
    hint: "提交 1–500 条历史信息到 queue=archive，并自动确保短信助手处于启用状态。归档队列与实时调度完全隔离，仅存储与去重（同内容跳过并计入 skippedCount，同 key 不同内容返回 409），不会触发日常调度器。",
    auth: true, request: information.informationArchiveIngestRequestSchema, response: information.informationArchiveIngestResponse,
    errorResponses: {
      400: { description: "整批或任一条目非法；不会提交任何条目", schema: errorResponse },
      409: { description: "同 key 不同内容冲突", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "runArchiveInformation",
    method: "post", path: "/api/information/archive/run", tag: "信息后台", summary: "触发历史归档队列批量提炼习惯与总览简报",
    hint: "逐批消化 queue=archive 待处理条目并向通用习惯库（/api/habits/sms）增量提交习惯更新（中间批次不推送通知）；当归档队列 pending=0 且不再存在非内容审核的失败时，最多生成 1 条 <=1200 字简报发往主对话。多条目批次若被上游内容安全审核（MODEL_CONTENT_REJECTED）拒绝会自动二分隔离：仅真正触发审核的条目失败，同批其余条目正常处理；此时响应 status 可能为 partial 且 briefingPublished=true，仅被审核跳过的条目数会在简报中自然告知。瞬时/全局故障（网络、5xx、无效结果）仍整批失败并阻断简报，可传 retryFailed=true 重试失败条目；队列为空返回 409 NO_PENDING，忙返回 409 BUSY。",
    auth: true, request: information.informationArchiveRunRequestSchema, response: information.informationArchiveRunResponse,
    errorResponses: {
      400: { description: "非法请求", schema: errorResponse },
      409: { description: "NO_PENDING、BUSY 或后台已暂停", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "listInformationItems",
    method: "get", path: "/api/information/items", tag: "信息后台", summary: "分页读取原始信息条目与判定结果",
    hint: "按接纳时间倒序 SQL 分页读取，支持按 queue（realtime/archive）与 status 过滤；已产生判定结果时直接投影 decision（silent/notify）与 reason 理由；limit 默认 20、范围 1–100。",
    auth: true, query: information.informationItemsQuerySchema, response: information.informationItemsResponse,
    errorResponses: {
      400: { description: "非法查询或游标", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "getInformationItem",
    method: "get", path: "/api/information/items/:itemId", tag: "信息后台", summary: "读取单条信息与关联 run",
    hint: "返回原始条目（已判定时含 decision 与 reason）及关联执行记录；不存在返回 404。",
    auth: true, response: information.informationItemDetailResponse,
    errorResponses: {
      400: { description: "非法 itemId", schema: errorResponse },
      404: { description: "条目不存在", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "getInformationStatus",
    method: "get", path: "/api/information/status", tag: "信息后台", summary: "读取信息后台实时与归档队列进度统计",
    hint: "分别返回日常实时队列 pendingCount/failedCount 与历史归档队列 archive.{running, pendingCount, processedCount, failedCount}。",
    auth: true, response: information.informationStatusResponse,
    errorResponses: {
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "runInformationNow",
    method: "post", path: "/api/information/runs", tag: "信息后台", summary: "立即触发一次日常实时单周期分析",
    hint: "忽略批等待窗口，取最早的一批 queue=realtime pending 条目（最多 20 条，受 60000 字符保护）完成单周期模型判定与通知发布；可传 retryFailed=true 先把失败的实时条目重置为 pending 后重跑。多条目批次若被上游内容安全审核（MODEL_CONTENT_REJECTED）拒绝会自动二分隔离，仅真正触发审核的条目失败、其余条目正常通知。无待处理条目返回 409 NO_PENDING，禁用返回 409 DISABLED，忙返回 409 BUSY。",
    auth: true, request: information.informationRunRequestSchema, response: information.informationRunDetailResponse,
    errorResponses: {
      400: { description: "非法请求", schema: errorResponse },
      409: { description: "DISABLED、NO_PENDING、BUSY 或已暂停", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "listInformationRuns",
    method: "get", path: "/api/information/runs", tag: "信息后台", summary: "分页读取信息处理 run",
    hint: "按开始时间倒序读取执行记录，支持按 kind（realtime/archive）与 status 过滤；包含逐 item 决策与通知投递回执。",
    auth: true, query: information.informationRunsQuerySchema, response: information.informationRunsResponse,
    errorResponses: {
      400: { description: "非法查询或游标", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "getInformationRun",
    method: "get", path: "/api/information/runs/:runId", tag: "信息后台", summary: "读取单个信息处理 run 与原始条目",
    hint: "返回 run 决策、发布状态与本批原始条目；不存在返回 404。",
    auth: true, response: information.informationRunDetailResponse,
    errorResponses: {
      400: { description: "非法 runId", schema: errorResponse },
      404: { description: "run 不存在", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
];
