import { randomUUID } from "node:crypto";
import type { ManagedSqliteDatabase } from "../../storage/sqlite-database.js";
import {
  notificationRecord, type NotificationDeliveryStatus,
  type NotificationPage, type NotificationRecord,
} from "../../shared/notification-contract.js";

import type { InsertNotification, NotificationChannel, NotificationRepository } from "../domain/notification-service.js";

type RecordRow = {
  id: string; payload: string; revision: number; read_at: string | null;
  conversation: NotificationDeliveryStatus; system: NotificationDeliveryStatus;
};
const toRecord = (row: RecordRow): NotificationRecord => notificationRecord.parse({
  ...JSON.parse(row.payload), id: row.id, revision: row.revision, readAt: row.read_at,
  delivery: { conversation: row.conversation, system: row.system },
});

export const createNotificationRepository = (db: ManagedSqliteDatabase): NotificationRepository => {
  const query = `SELECT record.*, conversation.status AS conversation, system.status AS system
    FROM notifications_records record
    JOIN notifications_deliveries conversation ON conversation.notification_id = record.id AND conversation.channel = 'conversation'
    JOIN notifications_deliveries system ON system.notification_id = record.id AND system.channel = 'system'`;
  const detail = db.database.prepare(`${query} WHERE record.id = ?`);
  const bySource = db.database.prepare(`${query} WHERE record.kind = ? AND record.source_id = ?`);
  const page = db.database.prepare(`${query} WHERE record.revision > ? ORDER BY record.revision LIMIT ?`);
  const due = db.database.prepare(`${query}
    JOIN notifications_deliveries pending ON pending.notification_id = record.id
    WHERE pending.channel = ? AND pending.status = 'pending' AND pending.next_attempt_at <= ?
    ORDER BY pending.next_attempt_at, record.revision LIMIT 1`);
  const nextRevision = "(SELECT coalesce(max(revision), 0) + 1 FROM notifications_records)";
  const insert = db.database.prepare(`INSERT INTO notifications_records (id, kind, source_id, payload, revision)
    VALUES (?, ?, ?, ?, ${nextRevision})`);
  const insertDelivery = db.database.prepare(`INSERT INTO notifications_deliveries
    (notification_id, channel, status, next_attempt_at) VALUES (?, ?, ?, ?)`);
  const read = db.database.prepare(`UPDATE notifications_records SET read_at = ?, revision = ${nextRevision}
    WHERE id = ? AND read_at IS NULL`);
  const bump = db.database.prepare(`UPDATE notifications_records SET revision = ${nextRevision} WHERE id = ?`);
  const settle = db.database.prepare(`UPDATE notifications_deliveries SET status = ?
    WHERE notification_id = ? AND channel = ? AND status = 'pending'`);
  const retry = db.database.prepare(`UPDATE notifications_deliveries
    SET next_attempt_at = ? + min(300000, 1000 * (1 << min(attempts, 9))), attempts = attempts + 1
    WHERE notification_id = ? AND channel = ? AND status = 'pending'`);
  const get = (id: string) => {
    const row = detail.get(id) as RecordRow | undefined;
    return row && toRecord(row);
  };

  // 业务来源键、通知身份和投递状态一起提交，重试沿用最初的记录。
  const insertRecord: InsertNotification = (input, delivery, now) => {
    const payload = JSON.stringify(input);
    const existing = bySource.get(input.kind, input.sourceId) as RecordRow | undefined;
    if (existing) {
      if (existing.payload !== payload) throw new Error("Notification source already has different content");
      return { record: toRecord(existing), changed: false };
    }
    const id = randomUUID();
    insert.run(id, input.kind, input.sourceId, payload);
    insertDelivery.run(id, "conversation", delivery.conversation, now);
    insertDelivery.run(id, "system", delivery.system, now);
    return { record: get(id)!, changed: true };
  };

  return {
    write: (work) => db.serialize(() => db.transaction(() => {
      let active = true;
      try {
        return work((...args) => {
          if (!active) throw new Error("Notification publisher requires its active transaction");
          return insertRecord(...args);
        });
      } finally {
        active = false;
      }
    })),
    get,
    list: (after: number, limit: number): NotificationPage => {
      const rows = page.all(after, limit + 1) as RecordRow[];
      const hasMore = rows.length > limit;
      const notifications = rows.slice(0, limit).map(toRecord);
      return { notifications, hasMore, cursor: notifications.at(-1)?.revision ?? after };
    },
    markRead: (id: string, timestamp: string) => db.serialize(() => db.transaction(() => {
      const changed = read.run(timestamp, id).changes === 1;
      return { record: get(id), changed };
    })),
    nextDue: (channel: NotificationChannel, now: number) => {
      const row = due.get(channel, now) as RecordRow | undefined;
      return row && toRecord(row);
    },
    settle: (id: string, channel: NotificationChannel, status: Exclude<NotificationDeliveryStatus, "pending">) =>
      db.serialize(() => db.transaction(() => {
        if (settle.run(status, id, channel).changes !== 1) return false;
        bump.run(id);
        return true;
      })),
    retry: (id: string, channel: NotificationChannel, now: number) => db.serialize(() => {
      retry.run(now, id, channel);
    }),
  };
};
