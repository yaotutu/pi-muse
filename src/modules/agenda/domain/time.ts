/**
 * 日程时间处理：自然日、钟点与带偏移的 ISO 时刻。
 *
 * 规则：
 * - 自然日和钟点没有时区含义，按配置的服务端时区解释。
 * - 带偏移的 ISO 时刻自带绝对含义，原样保留，不再二次换算。
 * - 没有偏移的本地时刻按给定时区换算成 UTC ISO，并记录所用时区。
 * - 换算只用平台内置能力，不引入第三方日期库。
 */

export type CalendarDate = { year: number; month: number; day: number };

export type ClockTime = { hour: number; minute: number; second: number; millisecond: number };

const CALENDAR_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const CLOCK_PATTERN = /^(\d{2}):(\d{2})$/;
// 允许小数秒：服务端返回的 UTC ISO 与客户端 DateTime.toIso8601String() 都会带毫秒。
const FRACTION = "(\\.\\d{1,9})?";
const LOCAL_DATE_TIME_PATTERN = new RegExp(
  `^(\\d{4})-(\\d{2})-(\\d{2})T(\\d{2}):(\\d{2})(?::(\\d{2}))?${FRACTION}$`,
);
const INSTANT_DATE_TIME_PATTERN = new RegExp(
  `^(\\d{4})-(\\d{2})-(\\d{2})T(\\d{2}):(\\d{2})(?::(\\d{2}))?${FRACTION}(Z|[+-]\\d{2}:\\d{2})$`,
);
const OFFSET_PATTERN = /^([+-])(\d{2}):(\d{2})$/;

/** 时区是否被平台支持（IANA 标识，如 Asia/Shanghai）。 */
export const isValidTimeZone = (timeZone: string): boolean => {
  if (!timeZone || timeZone.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
};

const isLeapYear = (year: number): boolean =>
  (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** 某年某月的天数；不借助 Date 构造，避免 0-99 年被折算到 1900+。 */
export const daysInMonth = (year: number, month: number): number => {
  const lengths = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return lengths[month - 1] ?? 0;
};

/** 严格解析自然日；不存在的日期（2 月 30 日之类）一律拒绝。 */
export const parseCalendarDate = (value: string): CalendarDate | undefined => {
  const match = CALENDAR_DATE_PATTERN.exec(value.trim());
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return undefined;
  if (day < 1 || day > daysInMonth(year, month)) return undefined;
  return { year, month, day };
};

/** 严格解析钟点（HH:mm）。 */
export const parseClockTime = (value: string): ClockTime | undefined => {
  const match = CLOCK_PATTERN.exec(value.trim());
  if (!match) return undefined;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return undefined;
  return { hour, minute, second: 0, millisecond: 0 };
};

export type ParsedDateTime =
  | { kind: "local"; date: CalendarDate; time: ClockTime }
  | { kind: "instant"; epochMs: number; iso: string };

const offsetToMinutes = (zone: string): number | undefined => {
  const match = OFFSET_PATTERN.exec(zone);
  if (!match) return undefined;
  const hours = Number(match[2]);
  const minutes = Number(match[3]);
  if (hours > 23 || minutes > 59) return undefined;
  const total = hours * 60 + minutes;
  return match[1] === "-" ? -total : total;
};

/**
 * 严格解析日期时间。
 * - 带 Z 或 ±HH:MM 的值是绝对时刻，返回原始 ISO 文本。
 * - 没有偏移的值是本地时刻，交给调用方按时区解释。
 * 小数秒被接受并保留到毫秒，服务端返回的 ISO 与客户端 DateTime.toIso8601String()
 * 都能原样回传。
 */
export const parseDateTime = (value: string): ParsedDateTime | undefined => {
  const text = value.trim();
  const instant = INSTANT_DATE_TIME_PATTERN.exec(text);
  if (instant) {
    const date = parseCalendarDate(`${instant[1]}-${instant[2]}-${instant[3]}`);
    const hour = Number(instant[4]);
    const minute = Number(instant[5]);
    const second = Number(instant[6] ?? "0");
    const millisecond = parseFraction(instant[7]);
    if (!date || hour > 23 || minute > 59 || second > 59 || millisecond === undefined) return undefined;
    const offsetMinutes = instant[8] === "Z" ? 0 : offsetToMinutes(instant[8]);
    if (offsetMinutes === undefined) return undefined;
    const epochMs = Date.UTC(date.year, date.month - 1, date.day, hour, minute, second) +
      millisecond - offsetMinutes * 60_000;
    return { kind: "instant", epochMs, iso: text };
  }
  const local = LOCAL_DATE_TIME_PATTERN.exec(text);
  if (local) {
    const date = parseCalendarDate(`${local[1]}-${local[2]}-${local[3]}`);
    const hour = Number(local[4]);
    const minute = Number(local[5]);
    const second = Number(local[6] ?? "0");
    const millisecond = parseFraction(local[7]);
    if (!date || hour > 23 || minute > 59 || second > 59 || millisecond === undefined) return undefined;
    return { kind: "local", date, time: { hour, minute, second, millisecond } };
  }
  return undefined;
};

/** 小数秒转毫秒；超过毫秒精度的部分直接截断。 */
const parseFraction = (raw: string | undefined): number | undefined => {
  if (!raw) return 0;
  const digits = raw.replace(".", "").slice(0, 3).padEnd(3, "0");
  return Number(digits);
};

const zoneParts = (epochMs: number, timeZone: string) => {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = formatter.formatToParts(new Date(epochMs));
  const values: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") values[part.type] = part.value;
  }
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    // 少数 ICU 版本在 h23 下仍输出 24，取模后归一到 0 点。
    hour: Number(values.hour) % 24,
    minute: Number(values.minute),
    second: Number(values.second),
  };
};

/** 指定时刻在该时区的 UTC 偏移毫秒数（东为正）。 */
const zoneOffsetMs = (epochMs: number, timeZone: string): number => {
  const parts = zoneParts(epochMs, timeZone);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - Math.floor(epochMs / 1000) * 1000;
};

/**
 * 把某时区里的本地时刻换算成 UTC 毫秒。
 * 夏令时切换边界用两轮修正收敛，避免偏移取自错误的一侧。
 */
export const localDateTimeToEpoch = (date: CalendarDate, time: ClockTime, timeZone: string): number => {
  const guess = Date.UTC(date.year, date.month - 1, date.day, time.hour, time.minute, time.second, time.millisecond);
  const first = guess - zoneOffsetMs(guess, timeZone);
  return guess - zoneOffsetMs(first, timeZone);
};

/** UTC ISO 文本；库里和对外响应统一用它表示绝对时刻。 */
export const formatUtcIso = (epochMs: number): string => new Date(epochMs).toISOString();

/** 某个绝对时刻在指定时区里落在哪个自然日。 */
export const calendarDateInZone = (epochMs: number, timeZone: string): string => {
  const parts = zoneParts(epochMs, timeZone);
  const year = String(parts.year).padStart(4, "0");
  const month = String(parts.month).padStart(2, "0");
  const day = String(parts.day).padStart(2, "0");
  return `${year}-${month}-${day}`;
};
