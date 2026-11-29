import { randomUUID } from "node:crypto";
import type { PublishNotificationsWith } from "../../../shared/notification-contract.js";
import type { ManagedSqliteDatabase } from "../../../storage/sqlite-database.js";
import type { AgendaItem, AgendaRepository, AgendaTriggeredReminder } from "../domain/types.js";
import {
  ensureAgendaModule,
  readAgendaItem,
  readAgendaItems,
  triggerDueReminders,
  writeAgendaItem,
} from "./agenda-schema.js";

/**
 * 日程仓储的 SQLite 实现。
 *
 * - 结构缺失或版本不符时明确失败，不静默当成空日程。
 * - 读改写在同一个 serialize 单元内完成，写入由同步事务包住；
 *   回调拿到的是与库内快照隔离的副本，原位修改不会污染基线。
 * - 到点扫描在单个事务内把待触发提醒标记为已触发并登记通知。
 */
export const createAgendaRepository = (
  managed: ManagedSqliteDatabase, publishWith: PublishNotificationsWith,
): AgendaRepository => {
  ensureAgendaModule(managed);
  return {
    list: (): Promise<AgendaItem[]> => managed.serialize(() => readAgendaItems(managed)),
    get: (id: string): Promise<AgendaItem | undefined> =>
      managed.serialize(() => readAgendaItem(managed, id)),
    insert: (item: AgendaItem): Promise<AgendaItem> =>
      managed.serialize(() => {
        managed.transaction(() => writeAgendaItem(managed, item));
        return item;
      }),
    update: (id: string, change: (item: AgendaItem) => AgendaItem | undefined): Promise<AgendaItem | undefined> =>
      managed.serialize(() => {
        const current = readAgendaItem(managed, id);
        if (!current) return undefined;
        const next = change(structuredClone(current));
        // 回调返回 undefined 表示放弃写入，不落库。
        if (!next) return undefined;
        managed.transaction(() => writeAgendaItem(managed, next));
        return next;
      }),
    remove: (id: string): Promise<boolean> =>
      managed.serialize(() =>
        managed.transaction(() =>
          managed.database.prepare("DELETE FROM agenda_items WHERE id = ?").run(id).changes > 0,
        ),
      ),
    triggerDueReminders: (input: {
      fireBefore: string;
      triggeredAt: string;
    }): Promise<AgendaTriggeredReminder[]> =>
      publishWith((publish) => triggerDueReminders(managed, input).map(({ itemId, reminder, title }) => {
        publish({
          kind: "agenda_reminder",
          strategy: "reminder",
          // 替换后提醒 ID 不变，每次从待触发转为已触发时分配新的来源键。
          sourceId: `${reminder.id}:${randomUUID()}`,
          occurredAt: input.triggeredAt,
          title: "日程提醒",
          body: title,
          target: { kind: "agenda_item", itemId },
        });
        return { itemId, reminder };
      })),
  };
};
