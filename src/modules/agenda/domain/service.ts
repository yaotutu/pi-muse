import { randomUUID } from "node:crypto";
import { AgendaError } from "./errors.js";
import {
  anchorInstant,
  itemCalendarRanges,
  normalizeDue,
  normalizeNotes,
  normalizeReminder,
  normalizeSchedule,
  normalizeTitle,
  type AgendaTimeContext,
} from "./validation.js";
import { parseCalendarDate } from "./time.js";
import type {
  AgendaCreateInput,
  AgendaItem,
  AgendaListQuery,
  AgendaReminderInput,
  AgendaRepository,
  AgendaTriggeredReminder,
  AgendaUpdateInput,
} from "./types.js";

export type AgendaServiceOptions = {
  /** 服务端时区（IANA 标识）；没有偏移的本地时刻与默认提醒时刻都按它解释。 */
  timeZone: string;
  /** 可注入的时钟，便于测试与后台补扫。 */
  now?: () => Date;
  /** 业务数据变化后的通知钩子；通知失败不影响已落盘的结果。 */
  onChanged?: () => void;
};

const hasOwn = (value: object, key: string): boolean => Object.hasOwn(value, key);

/**
 * 日程业务入口：条目、提醒与查询。
 *
 * 业务规则：
 * - 绝对提醒自带日期，条目没有安排或截止时也能只挂提醒；
 *   相对提醒必须落在对应锚点上，没有锚点时拒绝。
 * - 完成条目会取消它尚未触发的提醒；取消完成不会自动复活提醒。
 * - 置顶只能由用户显式发起，服务端不会自动置顶。
 * - 锚点（安排/截止）变化后，仍在等待的相对提醒按新锚点重算；
 *   锚点消失的相对提醒被取消，已触发的提醒保留触发事实不变。
 */
export const createAgendaService = (
  repository: AgendaRepository,
  options: AgendaServiceOptions,
) => {
  const timeZone = options.timeZone;
  const context: AgendaTimeContext = { timeZone };
  const now = options.now ?? (() => new Date());
  const timestamp = (): string => now().toISOString();

  const notifyChanged = () => {
    try {
      options.onChanged?.();
    } catch {
      // 通知仅用于让客户端重新读取，不能因此否认已经落盘的结果。
    }
  };

  const effectiveInstant = (item: AgendaItem): number | undefined => {
    if (item.schedule) return anchorInstant(item.schedule, context);
    if (item.due) return anchorInstant(item.due, context);
    return undefined;
  };

  const compareItems = (left: AgendaItem, right: AgendaItem): number => {
    const leftInstant = effectiveInstant(left);
    const rightInstant = effectiveInstant(right);
    if (leftInstant !== undefined && rightInstant !== undefined && leftInstant !== rightInstant) {
      return leftInstant - rightInstant;
    }
    if (leftInstant !== undefined && rightInstant === undefined) return -1;
    if (leftInstant === undefined && rightInstant !== undefined) return 1;
    if (left.createdAt !== right.createdAt) return left.createdAt < right.createdAt ? -1 : 1;
    return left.id.localeCompare(right.id);
  };

  const rangeFilter = (query: AgendaListQuery): ((item: AgendaItem) => boolean) => {
    const from = query.from;
    const to = query.to;
    if (from === undefined && to === undefined) return () => true;
    if (from !== undefined && !parseCalendarDate(from)) {
      throw new AgendaError("INVALID_INPUT", "Agenda query from must be a valid calendar date");
    }
    if (to !== undefined && !parseCalendarDate(to)) {
      throw new AgendaError("INVALID_INPUT", "Agenda query to must be a valid calendar date");
    }
    if (from !== undefined && to !== undefined && from >= to) {
      throw new AgendaError("INVALID_INPUT", "Agenda query from must not be after to");
    }
    return (item) => itemCalendarRanges(item, context).some(([first, last]) =>
      (from === undefined || last >= from) && (to === undefined || first < to));
  };

  const recomputeRelativeReminders = (item: AgendaItem): void => {
    for (const reminder of item.reminders) {
      if (reminder.kind === "absolute") continue;
      if (reminder.status !== "pending") continue;
      const anchor = reminder.kind === "before_start" ? item.schedule : item.due;
      if (!anchor) {
        reminder.status = "cancelled";
        continue;
      }
      const fireAt = anchorInstant(anchor, context) - (reminder.offsetMinutes ?? 0) * 60_000;
      reminder.fireAt = new Date(fireAt).toISOString();
    }
  };

  return {
    timeZone,

    list: async (query: AgendaListQuery = {}): Promise<AgendaItem[]> => {
      const status = query.status ?? "open";
      const needle = (query.q ?? "").trim().toLowerCase();
      const inRange = rangeFilter(query);
      const items = await repository.list();
      return items
        .filter((item) => {
          if (status === "open" && item.completedAt) return false;
          if (status === "completed" && !item.completedAt) return false;
          if (needle) {
            const inTitle = item.title.toLowerCase().includes(needle);
            const inNotes = (item.notes ?? "").toLowerCase().includes(needle);
            if (!inTitle && !inNotes) return false;
          }
          return inRange(item);
        })
        .sort(compareItems);
    },

    get: async (id: string): Promise<AgendaItem | undefined> => repository.get(id),

    create: async (input: AgendaCreateInput): Promise<AgendaItem> => {
      const title = normalizeTitle(input.title);
      const notes = normalizeNotes(input.notes);
      const schedule = input.schedule ? normalizeSchedule(input.schedule, context) : null;
      const due = input.due ? normalizeDue(input.due, context) : null;
      const createdAt = timestamp();
      const item: AgendaItem = {
        id: randomUUID(),
        title,
        notes,
        schedule,
        due,
        pinnedAt: null,
        completedAt: null,
        createdAt,
        updatedAt: createdAt,
        reminders: [],
      };
      item.reminders = (input.reminders ?? []).map((reminder) =>
        normalizeReminder(reminder, item, context, randomUUID()),
      );
      const saved = await repository.insert(item);
      notifyChanged();
      return saved;
    },

    update: async (id: string, patch: AgendaUpdateInput): Promise<AgendaItem | undefined> => {
      const updated = await repository.update(id, (current) => {
        if (patch.title !== undefined) current.title = normalizeTitle(patch.title);
        if (patch.notes !== undefined) current.notes = normalizeNotes(patch.notes);
        const scheduleChanged = hasOwn(patch, "schedule") && patch.schedule !== undefined;
        const dueChanged = hasOwn(patch, "due") && patch.due !== undefined;
        if (scheduleChanged) {
          current.schedule = patch.schedule ? normalizeSchedule(patch.schedule, context) : null;
        }
        if (dueChanged) {
          current.due = patch.due ? normalizeDue(patch.due, context) : null;
        }
        if (patch.pinned !== undefined) {
          // 只有用户的显式操作会改变置顶状态；重复置顶保留原始置顶时间。
          current.pinnedAt = patch.pinned ? (current.pinnedAt ?? timestamp()) : null;
        }
        if (patch.completed !== undefined) {
          if (patch.completed) {
            if (!current.completedAt) {
              current.completedAt = timestamp();
              for (const reminder of current.reminders) {
                if (reminder.status === "pending") reminder.status = "cancelled";
              }
            }
          } else {
            current.completedAt = null;
          }
        }
        if (scheduleChanged || dueChanged) recomputeRelativeReminders(current);
        current.updatedAt = timestamp();
        return current;
      });
      if (updated) notifyChanged();
      return updated;
    },

    addReminder: async (id: string, input: AgendaReminderInput): Promise<AgendaItem | undefined> => {
      const updated = await repository.update(id, (current) => {
        current.reminders.push(normalizeReminder(input, current, context, randomUUID()));
        current.updatedAt = timestamp();
        return current;
      });
      if (updated) notifyChanged();
      return updated;
    },

    replaceReminder: async (
      id: string,
      reminderId: string,
      input: AgendaReminderInput,
    ): Promise<AgendaItem | undefined> => {
      const updated = await repository.update(id, (current) => {
        const index = current.reminders.findIndex((reminder) => reminder.id === reminderId);
        if (index < 0) return undefined;
        const existing = current.reminders[index]!;
        const replacement = normalizeReminder(input, current, context, existing.id);
        // 替换保留提醒身份，但触发状态回到待触发。
        current.reminders[index] = { ...replacement, id: existing.id };
        current.updatedAt = timestamp();
        return current;
      });
      if (updated) notifyChanged();
      return updated;
    },

    cancelReminder: async (id: string, reminderId: string): Promise<AgendaItem | undefined> => {
      const updated = await repository.update(id, (current) => {
        const reminder = current.reminders.find((entry) => entry.id === reminderId);
        if (!reminder) return undefined;
        // 已触发的提醒保留触发事实，不回退成未触发。
        if (reminder.status === "pending") reminder.status = "cancelled";
        current.updatedAt = timestamp();
        return current;
      });
      if (updated) notifyChanged();
      return updated;
    },

    remove: async (id: string): Promise<boolean> => {
      const removed = await repository.remove(id);
      if (removed) notifyChanged();
      return removed;
    },

    /** 扫描到点提醒：状态在同一个事务里落库，调用方拿到的是已持久化的触发事实。 */
    sweepDue: async (): Promise<AgendaTriggeredReminder[]> => {
      const triggeredAt = timestamp();
      const triggered = await repository.triggerDueReminders({ fireBefore: triggeredAt, triggeredAt });
      if (triggered.length) notifyChanged();
      return triggered;
    },
  };
};

export type AgendaService = ReturnType<typeof createAgendaService>;
