/**
 * 日程域：待办条目的时间安排、提醒与状态。
 *
 * 条目本身不执行任何东西；提醒的到点判定由后台调度器完成，
 * 这里只维护诚实的时间与状态。
 */

/** 时间点类型：date 为自然日，time 为具体时刻。 */
export type AgendaTimeType = "date" | "time";

/**
 * 条目的时间安排。
 * - type=date：start/end 为自然日（YYYY-MM-DD），没有时区含义。
 * - type=time：start/end 为带偏移的 ISO 时刻；客户端给的本地时刻
 *   会按服务端时区换算成 UTC ISO，并记录所用时区。
 */
export type AgendaSchedule = {
  type: AgendaTimeType;
  start: string;
  end?: string;
  timeZone?: string;
};

/** 条目的截止时间，与安排使用同一套自然日/时刻语义。 */
export type AgendaDue = {
  type: AgendaTimeType;
  value: string;
  timeZone?: string;
};

export type AgendaReminderKind = "absolute" | "before_start" | "before_due";

export type AgendaReminderStatus = "pending" | "triggered" | "cancelled";

export type AgendaReminder = {
  id: string;
  kind: AgendaReminderKind;
  /** 提醒到点时刻（UTC ISO）；相对提醒按锚点减去提前量算出。 */
  fireAt: string;
  status: AgendaReminderStatus;
  /** 实际触发时刻；未触发时为 null。 */
  triggeredAt: string | null;
  /** 绝对提醒的锚点时刻；相对提醒没有该字段。 */
  at?: string;
  /** 相对提醒的提前分钟数；绝对提醒没有该字段。 */
  offsetMinutes?: number;
};

export type AgendaItem = {
  id: string;
  title: string;
  notes: string | null;
  schedule: AgendaSchedule | null;
  due: AgendaDue | null;
  /** 置顶时间；只有用户显式置顶时才有值，服务端不会自动置顶。 */
  pinnedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  reminders: AgendaReminder[];
};

/** 提醒输入：绝对提醒给自然日或时刻，相对提醒给锚点与提前量。 */
export type AgendaReminderInput =
  | { kind: "absolute"; date: string; time?: string | null }
  | { kind: "absolute"; at: string }
  | { kind: "before_start"; offsetMinutes: number }
  | { kind: "before_due"; offsetMinutes: number };

export type AgendaScheduleInput = {
  type: AgendaTimeType;
  start: string;
  end?: string | null;
  timeZone?: string | null;
};

export type AgendaDueInput = {
  type: AgendaTimeType;
  value: string;
  timeZone?: string | null;
};

export type AgendaCreateInput = {
  title: string;
  notes?: string | null;
  schedule?: AgendaScheduleInput | null;
  due?: AgendaDueInput | null;
  reminders?: readonly AgendaReminderInput[];
};

export type AgendaUpdateInput = {
  title?: string;
  notes?: string | null;
  schedule?: AgendaScheduleInput | null;
  due?: AgendaDueInput | null;
  completed?: boolean;
  pinned?: boolean;
};

export type AgendaStatusFilter = "open" | "completed" | "all";

export type AgendaListQuery = {
  status?: AgendaStatusFilter;
  q?: string;
  /** 起始自然日（含）。 */
  from?: string;
  /** 结束自然日（不含）。 */
  to?: string;
};

/** 调度扫描到点提醒时返回的触发事实。 */
export type AgendaTriggeredReminder = {
  itemId: string;
  reminder: AgendaReminder;
};

/** 日程存储 port；实现由 storage adapter 注入。 */
export type AgendaRepository = {
  list: () => Promise<AgendaItem[]>;
  get: (id: string) => Promise<AgendaItem | undefined>;
  insert: (item: AgendaItem) => Promise<AgendaItem>;
  /** 单次读改写：回调返回 undefined 表示放弃写入，目标不存在时回调不执行。 */
  update: (id: string, change: (item: AgendaItem) => AgendaItem | undefined) => Promise<AgendaItem | undefined>;
  remove: (id: string) => Promise<boolean>;
  /** 把到点的待触发提醒标记为已触发，并在同一事务内落库。 */
  triggerDueReminders: (input: { fireBefore: string; triggeredAt: string }) => Promise<AgendaTriggeredReminder[]>;
};
