import { AgendaError } from "./errors.js";
import {
  calendarDateInZone,
  formatUtcIso,
  isValidTimeZone,
  localDateTimeToEpoch,
  parseCalendarDate,
  parseClockTime,
  parseDateTime,
  type CalendarDate,
} from "./time.js";
import type {
  AgendaDue,
  AgendaDueInput,
  AgendaItem,
  AgendaReminder,
  AgendaReminderInput,
  AgendaSchedule,
  AgendaScheduleInput,
} from "./types.js";

/** 标题、备注与提醒提前量的边界；越界一律按输入错误拒绝，不静默截断语义。 */
export const AGENDA_TITLE_MAX_LENGTH = 200;
export const AGENDA_NOTES_MAX_LENGTH = 2000;
export const AGENDA_REMINDER_OFFSET_MAX_MINUTES = 60 * 24 * 30;
/** 绝对提醒只给自然日时的默认时刻，按服务端时区解释。 */
export const AGENDA_DEFAULT_REMINDER_TIME = "09:00";

export type AgendaTimeContext = { timeZone: string };

// 显式标注 never 返回类型，让调用点之后的代码被正确收窄。
const invalid: (message: string) => never = (message: string) => {
  throw new AgendaError("INVALID_INPUT", message);
};

export const normalizeTitle = (raw: string): string => {
  const title = typeof raw === "string" ? raw.trim() : "";
  if (!title) invalid("Agenda title must not be empty");
  if (title.length > AGENDA_TITLE_MAX_LENGTH) {
    invalid(`Agenda title must not exceed ${AGENDA_TITLE_MAX_LENGTH} characters`);
  }
  return title;
};

export const normalizeNotes = (raw: string | null | undefined): string | null => {
  if (raw === undefined || raw === null) return null;
  const notes = typeof raw === "string" ? raw.trim() : "";
  if (!notes) return null;
  if (notes.length > AGENDA_NOTES_MAX_LENGTH) {
    invalid(`Agenda notes must not exceed ${AGENDA_NOTES_MAX_LENGTH} characters`);
  }
  return notes;
};

const validateTimeZone = (raw: string): string => {
  const timeZone = raw.trim();
  if (!isValidTimeZone(timeZone)) invalid(`Agenda time zone is not supported: ${timeZone}`);
  return timeZone;
};

const compareCalendarDate = (left: CalendarDate, right: CalendarDate): number => {
  if (left.year !== right.year) return left.year - right.year;
  if (left.month !== right.month) return left.month - right.month;
  return left.day - right.day;
};

type NormalizedInstant = { value: string; epochMs: number; timeZone?: string };

/**
 * 归一化一个时刻。
 * - 带偏移的 ISO 保留原文本，只按偏移解释。
 * - 没有偏移的本地时刻按给定或服务端时区换算成 UTC ISO，并记录时区。
 */
const normalizeInstant = (
  raw: string,
  timeZone: string | undefined,
  context: AgendaTimeContext,
  label: string,
): NormalizedInstant => {
  const parsed = parseDateTime(raw);
  if (!parsed) invalid(`${label} must be a valid date-time`);
  if (parsed.kind === "instant") {
    return {
      value: parsed.iso,
      epochMs: parsed.epochMs,
      ...(timeZone ? { timeZone: validateTimeZone(timeZone) } : {}),
    };
  }
  const zone = timeZone ? validateTimeZone(timeZone) : context.timeZone;
  const epochMs = localDateTimeToEpoch(parsed.date, parsed.time, zone);
  return { value: formatUtcIso(epochMs), epochMs, timeZone: zone };
};

/** 归一化时间安排；结束时间不得早于开始时间。 */
export const normalizeSchedule = (
  input: AgendaScheduleInput,
  context: AgendaTimeContext,
): AgendaSchedule => {
  if (input?.type !== "date" && input?.type !== "time") {
    invalid("Agenda schedule type must be date or time");
  }
  if (input.type === "date") {
    const start = parseCalendarDate(String(input.start ?? ""));
    if (!start) invalid("Agenda schedule start must be a valid calendar date");
    const rawEnd = input.end === undefined || input.end === null ? undefined : String(input.end);
    const end = rawEnd === undefined ? undefined : parseCalendarDate(rawEnd);
    if (rawEnd !== undefined && !end) invalid("Agenda schedule end must be a valid calendar date");
    if (end && compareCalendarDate(end, start) < 0) {
      invalid("Agenda schedule end must not be before start");
    }
    return {
      type: "date",
      start: String(input.start).trim(),
      ...(rawEnd === undefined ? {} : { end: rawEnd.trim() }),
    };
  }
  const start = normalizeInstant(
    String(input.start ?? ""),
    input.timeZone ?? undefined,
    context,
    "Agenda schedule start",
  );
  const rawEnd = input.end === undefined || input.end === null ? undefined : String(input.end);
  const end = rawEnd === undefined
    ? undefined
    : normalizeInstant(rawEnd, input.timeZone ?? undefined, context, "Agenda schedule end");
  if (end && end.epochMs < start.epochMs) {
    invalid("Agenda schedule end must not be before start");
  }
  const zone = start.timeZone ?? end?.timeZone;
  return {
    type: "time",
    start: start.value,
    ...(end ? { end: end.value } : {}),
    ...(zone ? { timeZone: zone } : {}),
  };
};

/** 归一化截止时间。 */
export const normalizeDue = (input: AgendaDueInput, context: AgendaTimeContext): AgendaDue => {
  if (input?.type !== "date" && input?.type !== "time") {
    invalid("Agenda due type must be date or time");
  }
  if (input.type === "date") {
    if (!parseCalendarDate(String(input.value ?? ""))) {
      invalid("Agenda due value must be a valid calendar date");
    }
    return { type: "date", value: String(input.value).trim() };
  }
  const due = normalizeInstant(
    String(input.value ?? ""),
    input.timeZone ?? undefined,
    context,
    "Agenda due value",
  );
  return {
    type: "time",
    value: due.value,
    ...(due.timeZone ? { timeZone: due.timeZone } : {}),
  };
};

/** 安排或截止时间对应的绝对时刻；自然日按当天零点解释。 */
export const anchorInstant = (anchor: AgendaSchedule | AgendaDue, context: AgendaTimeContext): number => {
  const raw = "start" in anchor ? anchor.start : anchor.value;
  const zone = anchor.timeZone ?? context.timeZone;
  if (anchor.type === "date") {
    const date = parseCalendarDate(raw);
    if (!date) invalid("Agenda date is not a valid calendar date");
    return localDateTimeToEpoch(date, { hour: 0, minute: 0, second: 0, millisecond: 0 }, zone);
  }
  const parsed = parseDateTime(raw);
  if (!parsed) invalid("Agenda date-time is invalid");
  if (parsed.kind === "instant") return parsed.epochMs;
  return localDateTimeToEpoch(parsed.date, parsed.time, zone);
};

/**
 * 归一化提醒输入。
 * - absolute：给自然日（可带时刻，缺省 09:00）或直接给时刻；自带日期，
 *   因此条目没有安排或截止时也能只挂一条绝对提醒。
 * - before_start / before_due：按对应锚点减去提前量算出触发时刻，
 *   必须有对应锚点，没有锚点时拒绝。
 */
export const normalizeReminder = (
  input: AgendaReminderInput,
  item: AgendaItem,
  context: AgendaTimeContext,
  id: string,
): AgendaReminder => {
  const kind = input?.kind;
  if (kind === "absolute") {
    const raw = input as { date?: string | null; time?: string | null; at?: string | null };
    const hasDate = raw.date !== undefined && raw.date !== null;
    const hasAt = raw.at !== undefined && raw.at !== null;
    if (hasDate && hasAt) invalid("Agenda reminder accepts either date or at");
    if (!hasDate && !hasAt) invalid("Agenda reminder requires date or at");
    if (hasDate) {
      const date = parseCalendarDate(String(raw.date));
      if (!date) invalid("Agenda reminder date must be a valid calendar date");
      const rawTime = raw.time === undefined || raw.time === null
        ? AGENDA_DEFAULT_REMINDER_TIME
        : String(raw.time);
      const clock = parseClockTime(rawTime);
      if (!clock) invalid("Agenda reminder time must be a valid HH:mm clock");
      const epochMs = localDateTimeToEpoch(date, clock, context.timeZone);
      const value = formatUtcIso(epochMs);
      return { id, kind: "absolute", fireAt: value, status: "pending", triggeredAt: null, at: value };
    }
    const parsed = parseDateTime(String(raw.at));
    if (!parsed) invalid("Agenda reminder at must be a valid date-time");
    const epochMs = parsed.kind === "instant"
      ? parsed.epochMs
      : localDateTimeToEpoch(parsed.date, parsed.time, context.timeZone);
    const value = parsed.kind === "instant" ? parsed.iso : formatUtcIso(epochMs);
    return { id, kind: "absolute", fireAt: formatUtcIso(epochMs), status: "pending", triggeredAt: null, at: value };
  }
  if (kind === "before_start" || kind === "before_due") {
    const offsetMinutes = (input as { offsetMinutes?: unknown }).offsetMinutes;
    if (
      typeof offsetMinutes !== "number" ||
      !Number.isInteger(offsetMinutes) ||
      offsetMinutes < 0 ||
      offsetMinutes > AGENDA_REMINDER_OFFSET_MAX_MINUTES
    ) {
      invalid(
        `Agenda reminder offsetMinutes must be an integer between 0 and ${AGENDA_REMINDER_OFFSET_MAX_MINUTES}`,
      );
    }
    const anchor = kind === "before_start" ? item.schedule : item.due;
    if (!anchor) {
      invalid(
        kind === "before_start"
          ? "Agenda reminder before_start requires a schedule"
          : "Agenda reminder before_due requires a due date",
      );
    }
    const fireAt = formatUtcIso(anchorInstant(anchor, context) - offsetMinutes * 60_000);
    return { id, kind, fireAt, status: "pending", triggeredAt: null, offsetMinutes };
  }
  invalid("Agenda reminder kind must be absolute, before_start or before_due");
};

/** 用自然日区间表达安排，并把截止时间与提醒当作各自独立的日期。 */
export const itemCalendarRanges = (item: AgendaItem, context: AgendaTimeContext): [string, string][] => {
  const ranges: [string, string][] = [];
  const instanceDay = (epochMs: number) => calendarDateInZone(epochMs, context.timeZone);
  const point = (date: string) => ranges.push([date, date]);
  if (item.schedule) {
    const { type, start, end } = item.schedule;
    if (type === "date") ranges.push([start, end ?? start]);
    else {
      const firstDay = instanceDay(anchorInstant(item.schedule, context));
      const lastDay = end ? instanceDay(anchorInstant({ type, value: end }, context)) : firstDay;
      ranges.push([firstDay, lastDay]);
    }
  }
  if (item.due) {
    point(item.due.type === "date" ? item.due.value : instanceDay(anchorInstant(item.due, context)));
  }
  for (const reminder of item.reminders) {
    if (reminder.status !== "cancelled") point(instanceDay(Date.parse(reminder.fireAt)));
  }
  return ranges;
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * 严格校验库里读回的时间安排。
 * 只接受归一化后的形状：type=time 必须是带偏移的 ISO 时刻，
 * 自然日必须是真实存在的日期；坏数据直接报错，不静默补默认值。
 */
export const parseStoredSchedule = (value: unknown): AgendaSchedule | undefined => {
  if (!isPlainObject(value)) return undefined;
  if (value.type === "date") {
    if (typeof value.start !== "string" || !parseCalendarDate(value.start)) return undefined;
    if (value.end !== undefined) {
      if (typeof value.end !== "string" || !parseCalendarDate(value.end)) return undefined;
    }
    if (value.timeZone !== undefined) return undefined;
    return {
      type: "date",
      start: value.start,
      ...(typeof value.end === "string" ? { end: value.end } : {}),
    };
  }
  if (value.type === "time") {
    const start = typeof value.start === "string" ? parseDateTime(value.start) : undefined;
    if (!start || start.kind !== "instant") return undefined;
    if (value.end !== undefined) {
      const end = typeof value.end === "string" ? parseDateTime(value.end) : undefined;
      if (!end || end.kind !== "instant") return undefined;
    }
    if (value.timeZone !== undefined && typeof value.timeZone !== "string") return undefined;
    return {
      type: "time",
      start: value.start as string,
      ...(typeof value.end === "string" ? { end: value.end } : {}),
      ...(typeof value.timeZone === "string" ? { timeZone: value.timeZone } : {}),
    };
  }
  return undefined;
};

/** 严格校验库里读回的截止时间，规则与安排一致。 */
export const parseStoredDue = (value: unknown): AgendaDue | undefined => {
  if (!isPlainObject(value)) return undefined;
  if (value.type === "date") {
    if (typeof value.value !== "string" || !parseCalendarDate(value.value)) return undefined;
    if (value.timeZone !== undefined) return undefined;
    return { type: "date", value: value.value };
  }
  if (value.type === "time") {
    const due = typeof value.value === "string" ? parseDateTime(value.value) : undefined;
    if (!due || due.kind !== "instant") return undefined;
    if (value.timeZone !== undefined && typeof value.timeZone !== "string") return undefined;
    return {
      type: "time",
      value: value.value as string,
      ...(typeof value.timeZone === "string" ? { timeZone: value.timeZone } : {}),
    };
  }
  return undefined;
};
