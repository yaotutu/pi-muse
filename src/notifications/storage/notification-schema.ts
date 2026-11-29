import type { SqliteModule } from "../../storage/sqlite-modules.js";

export const notificationsModule: SqliteModule = {
  id: "notifications",
  version: 1,
  tables: ["notifications_records", "notifications_deliveries"],
  ddl: [
    `CREATE TABLE IF NOT EXISTS notifications_records (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      source_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      revision INTEGER NOT NULL UNIQUE,
      read_at TEXT,
      UNIQUE (kind, source_id)
    ) STRICT`,
    `CREATE TABLE IF NOT EXISTS notifications_deliveries (
      notification_id TEXT NOT NULL REFERENCES notifications_records(id),
      channel TEXT NOT NULL CHECK (channel IN ('conversation', 'system')),
      status TEXT NOT NULL CHECK (status IN ('pending', 'delivered', 'skipped', 'unavailable')),
      attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt_at INTEGER NOT NULL,
      PRIMARY KEY (notification_id, channel)
    ) STRICT`,
    `CREATE INDEX IF NOT EXISTS notifications_deliveries_due
      ON notifications_deliveries (channel, next_attempt_at) WHERE status = 'pending'`,
  ],
};
