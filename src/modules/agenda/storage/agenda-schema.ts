import type { DatabaseSync } from "node:sqlite";
import {
  ensureSqliteModules,
  SQLITE_MODULE_LEDGER_TABLE,
  type SqliteModule,
} from "../../../storage/sqlite-modules.js";
import type { ManagedSqliteDatabase } from "../../../storage/sqlite-database.js";
import { parseStoredDue, parseStoredSchedule } from "../domain/validation.js";
import type {
  AgendaDue,
  AgendaItem,
  AgendaReminder,
  AgendaReminderKind,
  AgendaReminderStatus,
  AgendaSchedule,
  AgendaTriggeredReminder,
} from "../domain/types.js";

/**
 * agenda 模块在 main.sqlite 的表结构与行映射。
 *
 * - 条目与提醒各占一张表：条目保存安排、截止与状态，提醒保存触发时刻与状态；
 *   读取只声明显式列，写入只写已知列。
 * - 安排与截止按归一化后的 JSON 保存，读回时做严格形状校验；坏数据明确报错，
 *   不静默过滤也不补默认值。
 * - 提醒通过外键挂在条目上，删除条目由数据库级联清理提醒，不留孤儿行。
 * - 状态与类型用 CHECK 约束在库层兜底，读取与写入两端再做一次同样的领域校验。
 */

export const agendaSqliteModule: SqliteModule = {
  id: "agenda",
  version: 1,
  tables: ["agenda_items", "agenda_reminders"],
  ddl: [
    `CREATE TABLE IF NOT EXISTS agenda_items (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      notes TEXT,
      schedule TEXT,
      due TEXT,
      pinned_at TEXT,
      completed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS agenda_reminders (
      id TEXT PRIMARY KEY,
      item_id TEXT NOT NULL REFERENCES agenda_items(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('absolute', 'before_start', 'before_due')),
      fire_at TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'triggered', 'cancelled')),
      triggered_at TEXT,
      at TEXT,
      offset_minutes INTEGER,
      position INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS agenda_reminders_item_id_index ON agenda_reminders (item_id)`,
    `CREATE INDEX IF NOT EXISTS agenda_reminders_pending_index ON agenda_reminders (status, fire_at)`,
  ],
};

const tableExists = (database: DatabaseSync, table: string): boolean =>
  Boolean(database.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?").get(table));

/**
 * 建立或校验 agenda 模块结构。
 * - 全新库：按账本规则登记本模块并建表。
 * - 账本里已登记 agenda：版本必须一致且表必须齐全，否则明确失败。
 * - 账本里已有别的模块但没有 agenda：视为结构未安装，明确失败，不擅自接管。
 */
export const ensureAgendaModule = (managed: ManagedSqliteDatabase): void => {
  const database = managed.database;
  if (!tableExists(database, SQLITE_MODULE_LEDGER_TABLE)) {
    ensureSqliteModules(managed, [agendaSqliteModule]);
    return;
  }
  const registered = database
    .prepare(`SELECT version FROM ${SQLITE_MODULE_LEDGER_TABLE} WHERE module = ?`)
    .get(agendaSqliteModule.id) as { version: number } | undefined;
  if (!registered) {
    const others = database
      .prepare(`SELECT module FROM ${SQLITE_MODULE_LEDGER_TABLE} WHERE module <> ?`)
      .all(agendaSqliteModule.id) as Array<{ module: string }>;
    if (others.length > 0) {
      throw new Error(
        `Invalid main database: agenda module is not installed; register ${agendaSqliteModule.id}Module before opening the agenda repository`,
      );
    }
    ensureSqliteModules(managed, [agendaSqliteModule]);
    return;
  }
  if (registered.version !== agendaSqliteModule.version) {
    throw new Error(
      `Invalid main database: module ${agendaSqliteModule.id} has version ${registered.version}, expected ${agendaSqliteModule.version}`,
    );
  }
  for (const table of agendaSqliteModule.tables) {
    if (!tableExists(database, table)) {
      throw new Error(`Invalid main database: module ${agendaSqliteModule.id} is missing table ${table}`);
    }
  }
};

type ItemRow = {
  id: string;
  title: string;
  notes: string | null;
  schedule: string | null;
  due: string | null;
  pinned_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

type ReminderRow = {
  id: string;
  item_id: string;
  kind: string;
  fire_at: string;
  status: string;
  triggered_at: string | null;
  at: string | null;
  offset_minutes: number | null;
  position: number;
};

const REMINDER_KINDS: readonly AgendaReminderKind[] = ["absolute", "before_start", "before_due"];
const REMINDER_STATUSES: readonly AgendaReminderStatus[] = ["pending", "triggered", "cancelled"];

// 显式标注 never 返回类型，让调用点之后的代码被正确收窄。
const invalidData: (detail: string) => never = (detail: string) => {
  throw new Error(`Invalid agenda data: ${detail}`);
};

const mapReminder = (row: ReminderRow): AgendaReminder => {
  if (!REMINDER_KINDS.includes(row.kind as AgendaReminderKind)) {
    invalidData(`unknown reminder kind ${row.kind}`);
  }
  if (!REMINDER_STATUSES.includes(row.status as AgendaReminderStatus)) {
    invalidData(`unknown reminder status ${row.status}`);
  }
  if (!row.id || !row.fire_at || Number.isNaN(Date.parse(row.fire_at))) {
    invalidData(`reminder ${row.id} has no valid fire time`);
  }
  if (row.status === "triggered" && !row.triggered_at) {
    invalidData(`reminder ${row.id} is triggered without a trigger time`);
  }
  if (row.offset_minutes !== null && !Number.isInteger(row.offset_minutes)) {
    invalidData(`reminder ${row.id} has a non-integer offset`);
  }
  return {
    id: row.id,
    kind: row.kind as AgendaReminderKind,
    fireAt: row.fire_at,
    status: row.status as AgendaReminderStatus,
    triggeredAt: row.triggered_at,
    ...(row.at !== null ? { at: row.at } : {}),
    ...(row.offset_minutes !== null ? { offsetMinutes: row.offset_minutes } : {}),
  };
};

const mapItem = (row: ItemRow, reminders: AgendaReminder[]): AgendaItem => {
  if (!row.id || !row.title || !row.created_at || !row.updated_at) {
    invalidData(`item ${row.id} is missing required columns`);
  }
  let schedule: AgendaSchedule | null = null;
  if (row.schedule !== null) {
    const parsed = parseStoredSchedule(JSON.parse(row.schedule));
    if (!parsed) invalidData(`item ${row.id} has an invalid schedule`);
    schedule = parsed;
  }
  let due: AgendaDue | null = null;
  if (row.due !== null) {
    const parsed = parseStoredDue(JSON.parse(row.due));
    if (!parsed) invalidData(`item ${row.id} has an invalid due`);
    due = parsed;
  }
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    schedule,
    due,
    pinnedAt: row.pinned_at,
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    reminders,
  };
};

const readItemRows = (managed: ManagedSqliteDatabase): ItemRow[] =>
  managed.database
    .prepare(
      "SELECT id, title, notes, schedule, due, pinned_at, completed_at, created_at, updated_at FROM agenda_items ORDER BY created_at, id",
    )
    .all() as ItemRow[];

const readReminderRows = (managed: ManagedSqliteDatabase): ReminderRow[] =>
  managed.database
    .prepare(
      "SELECT id, item_id, kind, fire_at, status, triggered_at, at, offset_minutes, position FROM agenda_reminders ORDER BY item_id, position, id",
    )
    .all() as ReminderRow[];

/** 读回全部条目及其提醒；顺序按创建时间，提醒按条目内位置。 */
export const readAgendaItems = (managed: ManagedSqliteDatabase): AgendaItem[] => {
  const rows = readItemRows(managed);
  const reminders = readReminderRows(managed);
  const byItem = new Map<string, AgendaReminder[]>();
  for (const row of reminders) {
    const list = byItem.get(row.item_id) ?? [];
    list.push(mapReminder(row));
    byItem.set(row.item_id, list);
  }
  return rows.map((row) => mapItem(row, byItem.get(row.id) ?? []));
};

/** 读回单个条目及其提醒。 */
export const readAgendaItem = (
  managed: ManagedSqliteDatabase,
  id: string,
): AgendaItem | undefined => {
  const row = managed.database
    .prepare(
      "SELECT id, title, notes, schedule, due, pinned_at, completed_at, created_at, updated_at FROM agenda_items WHERE id = ?",
    )
    .get(id) as ItemRow | undefined;
  if (!row) return undefined;
  const reminders = managed.database
    .prepare(
      "SELECT id, item_id, kind, fire_at, status, triggered_at, at, offset_minutes, position FROM agenda_reminders WHERE item_id = ? ORDER BY position, id",
    )
    .all(id) as ReminderRow[];
  return mapItem(row, reminders.map(mapReminder));
};

/**
 * 写入条目与提醒：条目整行 upsert，提醒按身份做增量更新。
 * 删除条目时由外键级联清理它的提醒。
 */
export const writeAgendaItem = (managed: ManagedSqliteDatabase, item: AgendaItem): void => {
  const database = managed.database;
  database
    .prepare(
      "INSERT INTO agenda_items (id, title, notes, schedule, due, pinned_at, completed_at, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT(id) DO UPDATE SET title = excluded.title, notes = excluded.notes, schedule = excluded.schedule, " +
      "due = excluded.due, pinned_at = excluded.pinned_at, completed_at = excluded.completed_at, " +
      "created_at = excluded.created_at, updated_at = excluded.updated_at",
    )
    .run(
      item.id,
      item.title,
      item.notes,
      item.schedule ? JSON.stringify(item.schedule) : null,
      item.due ? JSON.stringify(item.due) : null,
      item.pinnedAt,
      item.completedAt,
      item.createdAt,
      item.updatedAt,
    );
  const keep = new Set(item.reminders.map((reminder) => reminder.id));
  const existing = database
    .prepare("SELECT id FROM agenda_reminders WHERE item_id = ?")
    .all(item.id) as Array<{ id: string }>;
  for (const row of existing) {
    if (!keep.has(row.id)) database.prepare("DELETE FROM agenda_reminders WHERE id = ?").run(row.id);
  }
  item.reminders.forEach((reminder, index) => {
    database
      .prepare(
        "INSERT INTO agenda_reminders (id, item_id, kind, fire_at, status, triggered_at, at, offset_minutes, position) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) " +
        "ON CONFLICT(id) DO UPDATE SET item_id = excluded.item_id, kind = excluded.kind, fire_at = excluded.fire_at, " +
        "status = excluded.status, triggered_at = excluded.triggered_at, at = excluded.at, " +
        "offset_minutes = excluded.offset_minutes, position = excluded.position",
      )
      .run(
        reminder.id,
        item.id,
        reminder.kind,
        reminder.fireAt,
        reminder.status,
        reminder.triggeredAt,
        reminder.at ?? null,
        reminder.offsetMinutes ?? null,
        index,
      );
  });
};

/**
 * 把到点的待触发提醒标记为已触发。
 * 在调用方的事务中读取事项标题并写入触发状态，供通知登记使用同一份快照。
 */
export const triggerDueReminders = (
  managed: ManagedSqliteDatabase,
  input: { fireBefore: string; triggeredAt: string },
): (AgendaTriggeredReminder & { title: string })[] => {
  const database = managed.database;
  const rows = database.prepare(`
    SELECT reminder.*, item.title FROM agenda_reminders reminder
    JOIN agenda_items item ON item.id = reminder.item_id
    WHERE reminder.status = 'pending' AND reminder.fire_at <= ?
    ORDER BY reminder.fire_at, reminder.id
  `).all(input.fireBefore) as (ReminderRow & { title: string })[];
  const update = database.prepare("UPDATE agenda_reminders SET status = 'triggered', triggered_at = ? WHERE id = ?");
  return rows.map((row) => {
    update.run(input.triggeredAt, row.id);
    return {
      itemId: row.item_id,
      title: row.title,
      reminder: mapReminder({ ...row, status: "triggered", triggered_at: input.triggeredAt }),
    };
  });
};
