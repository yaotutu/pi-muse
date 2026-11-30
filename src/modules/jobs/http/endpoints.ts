import { jobsQuerySchema, jobControlSchema, updateJobSchema, jobsResponse, jobDetail, jobItem, deleteJobResponse, schedulesResponse } from "./schemas.js";
import type { EndpointSpec } from "../../../http/contracts/endpoint-spec.js";

export const jobsEndpoints: EndpointSpec[] = [
  {
    operationId: "listWorkspaceSchedules", method: "get", path: "/api/schedules", tag: "任务",
    summary: "查询工作区定时任务及来源", auth: true, response: schedulesResponse,
    hint: "用户任务可由任务接口操作，日程提醒须通过事项入口修改，系统任务在定时任务页只读。",
  },
  // ---- 定时任务（Jobs）----
  {
    operationId: "listJobs",
    method: "get", path: "/api/jobs", tag: "任务", summary: "查询定时任务列表",
    hint:
      "按条件查询定时任务列表。支持按 sessionId 过滤与排序，全量返回不分页。时区规则：每日任务（daily=true）设定时刻 at 为 HH:mm，按服务端本地时区（GET /api/health.timeZone）解释；下一次运行时刻 nextRunAt 统一以带 Z 的 ISO 8601 UTC 字符串返回，前端通过 new Date(nextRunAt) 即可自动转为本地时间展示。",
    auth: true, query: jobsQuerySchema, response: jobsResponse,
  },
  {
    operationId: "getJob",
    method: "get", path: "/api/jobs/:id", tag: "任务", summary: "定时任务详情（含时间线）",
    hint:
      "读取指定定时任务的详细信息及操作/运行时间线；任务不存在返回 404。",
    auth: true, response: jobDetail,
  },
  {
    operationId: "controlJob",
    method: "post", path: "/api/jobs/:id/control", tag: "任务", summary: "控制定时任务（pause/resume/cancel/retry）",
    hint:
      "对定时任务执行生命周期操作：pause=暂停调度，resume=恢复调度，cancel=取消任务，retry=失败任务立即重试。pause 只影响后续调度，不中止正在执行的一轮。",
    auth: true, request: jobControlSchema, response: jobItem,
  },
  {
    operationId: "updateJob",
    method: "patch", path: "/api/jobs/:id", tag: "任务", summary: "修改定时任务",
    hint:
      "修改定时任务的提示词（prompt）、执行周期与时刻（daily、at）。时刻设定规则：daily=true 时 at 必须为严格两位 HH:mm（00:00 至 23:59，前导零不可省略），按服务端本地时区解释，前端无需换算；daily=false 时 at 必须为带时区偏移的完整 ISO 8601 时间戳。非法日程返回 400 INVALID_SCHEDULE_FORMAT，不自动进位、不写入；合法日程按服务端本地时区计算并保存。修改时刻且任务处于调度中时，将自动重算下次触发时刻 nextRunAt（ISO 8601 UTC）。任务不存在返回 404。修改任务不改变归属。会话正在删除时返回 409 SESSION_DELETING。",
    auth: true, request: updateJobSchema, response: jobItem,
  },
  {
    operationId: "deleteJob",
    method: "delete", path: "/api/jobs/:id", tag: "任务", summary: "删除定时任务",
    hint:
      "彻底删除指定的定时任务；任务不存在返回 404。",
    auth: true, response: deleteJobResponse,
  },
];
