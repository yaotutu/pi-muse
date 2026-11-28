import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { createAgendaService } from "../../src/modules/agenda/domain/service.js";
import { createAgendaRepository } from "../../src/modules/agenda/storage/agenda-repository.js";
import { agendaSqliteModule } from "../../src/modules/agenda/storage/agenda-schema.js";
import { openSqliteDatabase, type ManagedSqliteDatabase } from "../../src/storage/sqlite-database.js";

const TIME_ZONE = "Asia/Shanghai";
const NOW = new Date("2026-11-01T00:00:00.000Z");

/** 隔离的 main.sqlite；测试不触碰真实实例目录。 */
const openFixture = async (t: TestContext) => {
  const directory = await mkdtemp(join(tmpdir(), "pi-muse-agenda-"));
  const managed = await openSqliteDatabase(join(directory, "main.sqlite"));
  t.after(async () => {
    await managed.close();
    await rm(directory, { recursive: true, force: true });
  });
  return managed;
};

const createService = (managed: ManagedSqliteDatabase) =>
  createAgendaService(createAgendaRepository(managed), { timeZone: TIME_ZONE, now: () => NOW });

test("the agenda module registers its own tables in the schema ledger", async (t) => {
  const managed = await openFixture(t);
  createAgendaRepository(managed);
  const ledger = managed.database
    .prepare("SELECT module, version FROM app_schema_migrations WHERE module = ?")
    .get(agendaSqliteModule.id) as { module: string; version: number } | undefined;
  assert.ok(ledger, "the agenda module must be registered in the schema ledger");
  assert.equal(ledger.module, "agenda");
  assert.equal(ledger.version, 1);
  for (const table of agendaSqliteModule.tables) {
    const row = managed.database
      .prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?")
      .get(table);
    assert.ok(row, `table ${table} must exist`);
  }
});

test("agenda items and reminders survive a repository round trip", async (t) => {
  const managed = await openFixture(t);
  const agenda = createService(managed);
  const created = await agenda.create({
    title: "开会",
    notes: "周会",
    schedule: { type: "time", start: "2026-12-01T09:00" },
    due: { type: "date", value: "2026-12-01" },
    reminders: [
      { kind: "absolute", date: "2026-12-01" },
      { kind: "before_start", offsetMinutes: 15 },
    ],
  });

  const stored = await createAgendaRepository(managed).get(created.id);
  assert.ok(stored);
  assert.equal(stored.title, "开会");
  assert.equal(stored.notes, "周会");
  assert.deepEqual(stored.schedule, {
    type: "time",
    start: "2026-12-01T01:00:00.000Z",
    timeZone: TIME_ZONE,
  });
  assert.deepEqual(stored.due, { type: "date", value: "2026-12-01" });
  assert.equal(stored.reminders.length, 2);
  assert.equal(stored.reminders[0]?.fireAt, "2026-12-01T01:00:00.000Z");
  assert.equal(stored.reminders[1]?.offsetMinutes, 15);
  assert.equal(stored.reminders[1]?.status, "pending");
  assert.equal(stored.reminders[1]?.triggeredAt, null);
});

test("mutations commit atomically and an abandoned change writes nothing", async (t) => {
  const managed = await openFixture(t);
  const agenda = createService(managed);
  const created = await agenda.create({ title: "写周报", due: { type: "date", value: "2026-12-01" } });

  const updated = await agenda.update(created.id, { title: "写月报", completed: true });
  assert.equal(updated?.title, "写月报");
  assert.equal(updated?.completedAt, NOW.toISOString());

  const repository = createAgendaRepository(managed);
  const abandoned = await repository.update(created.id, () => undefined);
  assert.equal(abandoned, undefined);
  const stored = await repository.get(created.id);
  assert.equal(stored?.title, "写月报");
  assert.equal(stored?.completedAt, NOW.toISOString());

  const missing = await repository.update("does-not-exist", (item) => item);
  assert.equal(missing, undefined);
});

test("deleting an item cascades to its reminders", async (t) => {
  const managed = await openFixture(t);
  const agenda = createService(managed);
  const created = await agenda.create({
    title: "取件",
    due: { type: "date", value: "2026-12-01" },
    reminders: [{ kind: "absolute", date: "2026-12-01" }],
  });
  assert.ok(await createAgendaRepository(managed).remove(created.id));
  const remaining = managed.database
    .prepare("SELECT COUNT(*) AS count FROM agenda_reminders WHERE item_id = ?")
    .get(created.id) as { count: number };
  assert.equal(remaining.count, 0);
});

test("the due sweep persists triggered reminders in the database", async (t) => {
  const managed = await openFixture(t);
  let clock = new Date("2026-12-01T00:00:00.000Z");
  const agenda = createAgendaService(createAgendaRepository(managed), {
    timeZone: TIME_ZONE,
    now: () => clock,
  });
  const created = await agenda.create({
    title: "吃药",
    due: { type: "date", value: "2026-12-01" },
    reminders: [{ kind: "absolute", date: "2026-12-01" }],
  });

  clock = new Date("2026-12-01T02:00:00.000Z");
  const triggered = await agenda.sweepDue();
  assert.equal(triggered.length, 1);
  assert.equal(triggered[0]?.itemId, created.id);

  // 用新的仓储实例读回，确认触发状态已经落库而不是只在内存里。
  const stored = await createAgendaRepository(managed).get(created.id);
  assert.equal(stored?.reminders[0]?.status, "triggered");
  assert.equal(stored?.reminders[0]?.triggeredAt, clock.toISOString());

  const row = managed.database
    .prepare("SELECT status, triggered_at FROM agenda_reminders WHERE id = ?")
    .get(stored?.reminders[0]!.id) as { status: string; triggered_at: string | null };
  assert.equal(row.status, "triggered");
  assert.equal(row.triggered_at, clock.toISOString());
});

test("invalid stored agenda data is rejected instead of being repaired", async (t) => {
  const managed = await openFixture(t);
  const agenda = createService(managed);
  const created = await agenda.create({ title: "坏数据", due: { type: "date", value: "2026-12-01" } });
  managed.database
    .prepare("UPDATE agenda_items SET due = ? WHERE id = ?")
    .run(JSON.stringify({ type: "date", value: "2026-02-30" }), created.id);
  await assert.rejects(() => createAgendaRepository(managed).list());
});
