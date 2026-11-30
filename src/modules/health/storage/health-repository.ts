import type { SQLOutputValue } from "node:sqlite";
import type { ManagedSqliteDatabase } from "../../../storage/sqlite-database.js";
import { ensureSqliteModules, type SqliteModule } from "../../../storage/sqlite-modules.js";
import { profileSchema, recordKind, recordSchema } from "../http/health-contract.js";
import type { HealthRecord } from "../domain/types.js";
import { HealthRecordConflict, InvalidRecordDetails, type HealthRepository } from "../domain/service.js";

const versionColumn = "version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)";

export const healthSqliteModule: SqliteModule = {
  id: "health", version: 2, tables: ["health_profile", "health_records"],
  migrate: (db, fromVersion) => {
    if (fromVersion !== 1) throw new Error(`Unsupported health schema version ${fromVersion}`);
    db.exec(`ALTER TABLE health_records ADD COLUMN ${versionColumn}`);
  },
  ddl: [
    `CREATE TABLE health_profile (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL CHECK (json_type(data) = 'object'))`,
    `CREATE TABLE health_records (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN (${recordKind.options.map((kind) => `'${kind}'`).join(", ")})), title TEXT NOT NULL,
      occurred_at TEXT NOT NULL, details TEXT NOT NULL CHECK (json_type(details) = 'object'),
      related_id TEXT REFERENCES health_records(id) ON DELETE SET NULL CHECK (related_id IS NULL OR kind = 'symptom'),
      ${versionColumn}
    ) STRICT`,
    `CREATE INDEX health_records_time ON health_records (occurred_at DESC, id DESC)`,
    `CREATE INDEX health_records_kind_time ON health_records (kind, occurred_at DESC, id DESC)`,
    `CREATE INDEX health_records_related ON health_records (related_id)`,
  ],
};

const decode = (row: Record<string, SQLOutputValue>): HealthRecord => recordSchema.parse({
  id: row.id, kind: row.kind, title: row.title, occurredAt: row.occurred_at, version: row.version,
  details: { ...JSON.parse(String(row.details)), ...(row.related_id == null ? {} : { relatedRecordId: row.related_id }) },
});

export const createHealthRepository = async (managed: ManagedSqliteDatabase): Promise<HealthRepository> => {
  await managed.serialize(() => ensureSqliteModules(managed, [healthSqliteModule]));
  const db = managed.database;
  const columns = "id, kind, title, occurred_at, details, related_id, version";
  const encodeDetails = (record: HealthRecord) => {
    if (record.kind !== "symptom") return [JSON.stringify(record.details), null] as const;
    const { relatedRecordId, ...details } = record.details;
    if (relatedRecordId) {
      const target = db.prepare("SELECT kind FROM health_records WHERE id = ?").get(relatedRecordId);
      if (target?.kind !== "diet" && target?.kind !== "exercise") throw new InvalidRecordDetails();
    }
    return [JSON.stringify(details), relatedRecordId ?? null] as const;
  };
  const readProfile = () => {
    const row = db.prepare("SELECT data FROM health_profile WHERE id = 1").get();
    return row ? profileSchema.parse(JSON.parse(String(row.data))) : {};
  };
  const read = (id: string) => {
    const row = db.prepare(`SELECT ${columns} FROM health_records WHERE id = ?`).get(id);
    return row && decode(row);
  };
  // 读改写共用连接队列和事务，避免并发 PATCH 丢失无关字段。
  const write = <T>(work: () => T) => managed.serialize(() => managed.transaction(work));
  return {
    getProfile: () => managed.serialize(readProfile),
    updateProfile: (change) => write(() => {
      const next = change(readProfile());
      db.prepare(`INSERT INTO health_profile (id, data) VALUES (1, ?)
        ON CONFLICT (id) DO UPDATE SET data = excluded.data`).run(JSON.stringify(next));
      return next;
    }),
    list: ({ kind, from, to }, limit = -1) => managed.serialize(() => {
      const conditions = [];
      const params = [];
      if (kind !== undefined) { conditions.push("kind = ?"); params.push(kind); }
      if (from !== undefined) { conditions.push("occurred_at >= ?"); params.push(`${from}T00:00:00.000Z`); }
      if (to !== undefined) { conditions.push("occurred_at < ?"); params.push(`${to}T00:00:00.000Z`); }
      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      return db.prepare(`SELECT ${columns} FROM health_records ${where}
        ORDER BY occurred_at DESC, id DESC LIMIT ?`).all(...params, limit).map(decode);
    }),
    get: (id) => managed.serialize(() => read(id)),
    insert: (record) => write(() => {
      db.prepare(`INSERT INTO health_records (${columns}) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(record.id, record.kind, record.title, record.occurredAt, ...encodeDetails(record), record.version);
      return record;
    }),
    update: (id, patch, expectedVersion) => write(() => {
      const current = read(id);
      if (!current) return undefined;
      if (current.version !== expectedVersion) throw new HealthRecordConflict();
      // 用已保存的类型校验替换后的详情；禁止通过 PATCH 修改类型。
      const parsed = recordSchema.safeParse({ ...current, ...patch, kind: current.kind, id: current.id, version: current.version + 1 });
      if (!parsed.success) throw new InvalidRecordDetails();
      const next = parsed.data;
      db.prepare("UPDATE health_records SET title = ?, occurred_at = ?, details = ?, related_id = ?, version = ? WHERE id = ?")
        .run(next.title, next.occurredAt, ...encodeDetails(next), next.version, id);
      return next;
    }),
    remove: (id) => write(() => {
      // 删除关联目标也会改变症状记录，须使其已打开的编辑草稿过期。
      db.prepare("UPDATE health_records SET related_id = NULL, version = version + 1 WHERE related_id = ?").run(id);
      return db.prepare("DELETE FROM health_records WHERE id = ?").run(id).changes > 0;
    }),
  };
};
