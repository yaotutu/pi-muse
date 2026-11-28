import { z } from "zod";
import { isSessionId } from "../../../conversation/domain/session-id.js";

// 来源会话会被用于通知投递，必须复用会话域的目录安全校验；未指定来源时投递主会话。
const originSessionIdSchema = z.string().refine(isSessionId, "Invalid originSessionId")
  .optional().describe("接收结果通知的已有会话 ID；省略使用 main。删除会话时由用户选择删除或转移所属任务。");

export const monitorsQuerySchema = z.strictObject({
  sessionId: z.string().refine(isSessionId, "Invalid sessionId").optional().describe("按归属会话过滤；省略表示不按会话过滤"),
  sort: z.enum(["createdAt", "lastCheckedAt", "status"]).optional().describe("排序字段，默认 createdAt"),
  order: z.enum(["asc", "desc"]).optional().describe("排序方向，默认 desc"),
});

export const monitorControlSchema = z.strictObject({
  action: z.enum(["pause", "resume", "stop"]).describe("stop 为终态"),
});

export const createMonitorSchema = z.strictObject({
  url: z.url().max(2048).regex(/^https?:\/\//, "http(s) only").describe("要监控的公网网页地址"),
  condition: z.enum(["change", "contains"]).describe(
    "change=内容指纹变化时通知（首检只建基线不通知）；contains=关键词从未命中到命中时通知（持续命中不重复）",
  ),
  value: z.string().max(200).optional().describe("contains 条件的关键词"),
  title: z.string().trim().min(1).max(120).optional().describe("展示标题，默认用 URL"),
  intervalMinutes: z.number().int().min(5).max(1440).optional().describe("检查间隔（分钟），默认 30，最小 5"),
  originSessionId: originSessionIdSchema,
});

export const updateMonitorSchema = z.strictObject({
  title: z.string().trim().min(1).max(120).optional().describe("展示标题"),
  url: z.url().max(2048).regex(/^https?:\/\//, "http(s) only").optional().describe("要监控的公网网页地址"),
  condition: z.enum(["change", "contains"]).optional().describe(
    "change=内容指纹变化时通知（首检只建基线不通知）；contains=关键词从未命中到命中时通知（持续命中不重复）",
  ),
  value: z.string().max(200).optional().describe("contains 条件的关键词"),
  intervalMinutes: z.number().int().min(5).max(1440).optional().describe("检查间隔（分钟），最小 5"),
});

export const monitorItem = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string(),
  condition: z.enum(["change", "contains"]),
  value: z.string().optional(),
  intervalMinutes: z.number(),
  status: z.enum(["active", "paused", "stopped"]),
  createdAt: z.string(),
  originSessionId: z.string().optional().describe("接收监控通知的来源会话；未指定时投递主会话"),
  lastCheckedAt: z.string().optional(),
  lastFingerprint: z.string().optional().describe("change 条件的内容指纹（内部）"),
  lastMatched: z.boolean().optional().describe("contains 条件上次是否命中"),
  lastNotifiedAt: z.string().optional(),
  checks: z.number().describe("累计检查次数"),
  error: z.string().optional().describe("上次抓取失败标记"),
});
export const monitorsResponse = z.object({
  monitors: z.array(monitorItem).describe("网页监控列表"),
});
export type MonitorsResponseDto = z.infer<typeof monitorsResponse>;
export const deleteMonitorResponse = z.object({
  ok: z.literal(true),
  id: z.string().describe("已删除的监控项 ID"),
});
export type DeleteMonitorResponseDto = z.infer<typeof deleteMonitorResponse>;

export type MonitorItemDto = z.infer<typeof monitorItem>;
