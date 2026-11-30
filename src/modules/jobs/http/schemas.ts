import { z } from "zod";
import { isSessionId } from "../../../conversation/domain/session-id.js";

export const jobsQuerySchema = z.strictObject({
  sessionId: z.string().refine(isSessionId, "Invalid sessionId").optional().describe("按归属会话过滤；省略表示不按会话过滤"),
  sort: z.enum(["nextRunAt", "updatedAt", "createdAt"]).default("nextRunAt").describe("排序字段，默认 nextRunAt"),
  order: z.enum(["asc", "desc"]).optional().describe("排序方向：按 nextRunAt 默认 asc，按 updatedAt/createdAt 默认 desc"),
});

export const jobControlSchema = z.strictObject({
  action: z.enum(["pause", "resume", "cancel", "retry"]).describe("控制动作：pause=暂停调度，resume=恢复调度，cancel=取消任务，retry=失败任务立即重试"),
});

export const updateJobSchema = z.strictObject({
  prompt: z.string().trim().min(1).max(2000).optional().describe("修改后的提醒/任务内容"),
  daily: z.boolean().optional().describe("是否每天重复"),
  // at 刻意不做 min(1)：空字符串也交给领域排期校验，与其它非法值一样返回
  // 400 INVALID_SCHEDULE_FORMAT，而不是请求结构错误 INVALID_REQUEST。
  at: z.string().trim().max(64).optional().describe("设定时刻：daily=true 时为严格两位 'HH:mm'（00:00 至 23:59，前导零必填，如 '09:00'），按服务端本地时区解释，前端无需转换；daily=false 时为带时区偏移的 ISO 8601 时间戳（如 '2026-10-22T09:00:00+08:00'）。非法日程返回 400 INVALID_SCHEDULE_FORMAT，不自动进位、不写入"),
});

export const jobItem = z.object({
  id: z.string().describe("定时任务唯一 ID"),
  title: z.string().describe("任务简短标题（由 prompt 截断）"),
  prompt: z.string().describe("到点后作为用户消息发给模型的内容"),
  kind: z.literal("job").describe("固定为 job"),
  source: z.literal("user"),
  access: z.literal("editable"),
  daily: z.boolean().describe("是否每天重复"),
  at: z.string().describe("定时设定时刻（daily 为 HH:mm，按服务端本地时区解释，前端无需转换；一次性为 ISO 8601 时间戳）"),
  enabled: z.boolean().describe("是否处于启用/调度状态"),
  status: z.enum(["scheduled", "running", "paused", "succeeded", "failed", "cancelled", "queued"]).describe(
    "任务状态：scheduled=已排期；running=执行中；paused=已暂停；succeeded=上次成功；failed=上次失败；cancelled=已取消；queued=排队中",
  ),
  createdAt: z.string().describe("创建时间（ISO 8601）"),
  updatedAt: z.string().describe("更新时间（ISO 8601）"),
  nextRunAt: z.string().optional().describe("下次计划触发时间（ISO 8601）"),
  lastRunAt: z.string().optional().describe("最近一次触发时间（ISO 8601）"),
  lastRunStatus: z.enum(["queued", "running", "succeeded", "failed", "cancelled"]).optional().describe("最近一次后台执行的状态"),
  lastRunId: z.string().optional().describe("最近一次后台执行 ID，可用于查询执行详情"),
  lastResult: z.string().optional().describe("最近一次执行结果文本摘要"),
  error: z.string().nullable().describe("错误信息（上次执行失败时非 null）"),
  originSessionId: z.string().optional().describe("所属会话 ID"),
});

export const jobsResponse = z.object({
  jobs: z.array(jobItem).describe("定时任务列表"),
});

export const runEvent = z.object({
  id: z.string(),
  taskId: z.string(),
  date: z.string(),
  kind: z.enum(["plan", "step", "observation", "approval", "result", "error", "status"]),
  title: z.string(),
  detail: z.string(),
});

export const jobDetail = z.object({
  job: jobItem,
  events: z.array(runEvent).describe("最近一次运行与控制操作的时间线"),
});

export const deleteJobResponse = z.object({
  ok: z.literal(true),
  id: z.string().describe("被删除的定时任务 ID"),
});

export type JobDto = z.infer<typeof jobItem>;
export type JobDetailDto = z.infer<typeof jobDetail>;
export type JobsResponseDto = z.infer<typeof jobsResponse>;
export type DeleteJobResponseDto = z.infer<typeof deleteJobResponse>;
export type RunEventDto = z.infer<typeof runEvent>;

const agendaSchedule = z.object({
  source: z.literal("agenda"),
  access: z.literal("open_source"),
  id: z.string(),
  itemId: z.string(),
  reminderId: z.string(),
  title: z.string(),
  fireAt: z.string(),
  triggeredAt: z.string().nullable(),
  status: z.enum(["pending", "triggered", "cancelled"]),
  reminderKind: z.enum(["absolute", "before_start", "before_due"]),
  offsetMinutes: z.number().optional(),
});

const systemSchedule = z.object({
  source: z.literal("system"),
  access: z.literal("read_only"),
  id: z.enum(["system:dream", "system:habits", "system:sms"]),
  title: z.string(),
  description: z.string(),
  enabled: z.boolean(),
  lastRun: z.object({ at: z.string(), status: z.string() }).optional(),
});

export const schedulesResponse = z.object({
  jobs: z.array(jobItem),
  managed: z.array(z.discriminatedUnion("source", [agendaSchedule, systemSchedule])),
});
export type SchedulesDto = z.infer<typeof schedulesResponse>;
