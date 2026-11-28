import { z } from "zod";

/**
 * 日程 HTTP 契约：请求、响应与端点说明的唯一来源。
 *
 * 时间语义：
 * - date 表示自然日（YYYY-MM-DD），按服务端时区理解，没有时刻含义。
 * - time 表示具体时刻；带偏移的 ISO 原样保留，没有偏移的本地时刻按 timeZone
 *   （缺省为服务端时区）换算成 UTC ISO。
 */

const isLeapYear = (year: number): boolean =>
  (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

const daysInMonth = (year: number, month: number): number => {
  const lengths = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return lengths[month - 1] ?? 0;
};

const isRealCalendarDate = (value: string): boolean => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(year, month);
};

export const calendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "必须是 YYYY-MM-DD 自然日")
  .refine(isRealCalendarDate, "必须是存在的自然日");

export const clockTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "必须是 HH:mm 时刻（24 小时制）");

export const dateTimeSchema = z
  .string()
  .regex(
    // 小数秒可选：服务端返回的 UTC ISO 与客户端 DateTime.toIso8601String() 都带毫秒。
    /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?(\.\d{1,9})?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)?$/,
    "必须是 ISO 8601 日期时间",
  );

export const timeZoneSchema = z
  .string()
  .min(1)
  .max(64)
  .describe("IANA 时区标识，如 Asia/Shanghai；没有偏移的时刻按此时区解释");

export const agendaScheduleSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("date"),
    start: calendarDateSchema.describe("安排开始自然日（含）"),
    end: calendarDateSchema.nullable().optional().describe("安排结束自然日（含）；缺省表示当天单日安排"),
  }),
  z.strictObject({
    type: z.literal("time"),
    start: dateTimeSchema.describe("安排开始时刻；带偏移按原样保留，无偏移按 timeZone 解释"),
    end: dateTimeSchema.nullable().optional().describe("安排结束时刻；不得早于开始时刻"),
    timeZone: timeZoneSchema.nullable().optional(),
  }),
]);

export const agendaDueSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("date"),
    value: calendarDateSchema.describe("截止自然日"),
  }),
  z.strictObject({
    type: z.literal("time"),
    value: dateTimeSchema.describe("截止时刻；带偏移按原样保留，无偏移按 timeZone 解释"),
    timeZone: timeZoneSchema.nullable().optional(),
  }),
]);

export const agendaReminderInputSchema = z.union([
  z.strictObject({
    kind: z.literal("absolute"),
    date: calendarDateSchema.describe("提醒所在自然日"),
    time: clockTimeSchema.nullable().optional().describe("当天提醒时刻；缺省为 09:00（服务端时区）"),
  }),
  z.strictObject({
    kind: z.literal("absolute"),
    at: dateTimeSchema.describe("提醒时刻；带偏移按原样保留，无偏移按服务端时区解释"),
  }),
  z.strictObject({
    kind: z.literal("before_start"),
    offsetMinutes: z.number().int().min(0).max(43_200).describe("相对安排开始的提前分钟数"),
  }),
  z.strictObject({
    kind: z.literal("before_due"),
    offsetMinutes: z.number().int().min(0).max(43_200).describe("相对截止时间的提前分钟数"),
  }),
]);

export const agendaCreateSchema = z.strictObject({
  title: z.string().trim().min(1).max(200).describe("条目标题"),
  notes: z.string().trim().max(2000).nullable().optional().describe("备注"),
  schedule: agendaScheduleSchema.nullable().optional().describe("时间安排；不填表示未定时间"),
  due: agendaDueSchema.nullable().optional().describe("截止时间；不填表示无截止"),
  reminders: z.array(agendaReminderInputSchema).max(20).optional().describe("随条目一起创建的提醒"),
});

export const agendaUpdateSchema = z.strictObject({
  title: z.string().trim().min(1).max(200).optional().describe("条目标题"),
  notes: z.string().trim().max(2000).nullable().optional().describe("备注；传 null 清空"),
  schedule: agendaScheduleSchema.nullable().optional().describe("时间安排；传 null 清空"),
  due: agendaDueSchema.nullable().optional().describe("截止时间；传 null 清空"),
  completed: z.boolean().optional().describe("完成状态；完成会取消尚未触发的提醒"),
  pinned: z.boolean().optional().describe("置顶状态；只有显式请求才会置顶"),
});

export const agendaItemsQuerySchema = z.strictObject({
  status: z.enum(["open", "completed", "all"]).optional().describe("完成状态过滤，缺省 open（未完成）"),
  q: z.string().trim().max(200).optional().describe("标题与备注的模糊匹配关键词"),
  from: calendarDateSchema.optional().describe("起始自然日（含）；按条目覆盖到的自然日过滤"),
  to: calendarDateSchema.optional().describe("结束自然日（不含）；按条目覆盖到的自然日过滤"),
});

export const agendaReminderView = z.object({
  id: z.string().describe("提醒 ID"),
  kind: z.enum(["absolute", "before_start", "before_due"]),
  fireAt: z.string().describe("触发时刻（UTC ISO）"),
  status: z.enum(["pending", "triggered", "cancelled"]),
  triggeredAt: z.string().nullable().describe("实际触发时刻；未触发为 null"),
  at: z.string().optional().describe("绝对提醒的锚点时刻；相对提醒没有该字段"),
  offsetMinutes: z.number().optional().describe("相对提醒的提前分钟数；绝对提醒没有该字段"),
});

export const agendaScheduleView = z.object({
  type: z.enum(["date", "time"]),
  start: z.string(),
  end: z.string().optional(),
  timeZone: z.string().optional(),
});

export const agendaDueView = z.object({
  type: z.enum(["date", "time"]),
  value: z.string(),
  timeZone: z.string().optional(),
});

export const agendaItemView = z.object({
  id: z.string(),
  title: z.string(),
  notes: z.string().nullable(),
  schedule: agendaScheduleView.nullable(),
  due: agendaDueView.nullable(),
  pinnedAt: z.string().nullable().describe("置顶时间；未置顶为 null"),
  completedAt: z.string().nullable().describe("完成时间；未完成为 null"),
  createdAt: z.string(),
  updatedAt: z.string(),
  reminders: z.array(agendaReminderView),
});

export const agendaItemsResponse = z.object({
  items: z.array(agendaItemView).describe("日程条目列表"),
});

export type AgendaItemDto = z.infer<typeof agendaItemView>;
export type AgendaItemsResponseDto = z.infer<typeof agendaItemsResponse>;
