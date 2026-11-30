import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { createAgendaRoutes } from "../../src/modules/agenda/http/agenda.js";
import { createAgendaService } from "../../src/modules/agenda/domain/service.js";
import { createAgendaRepository } from "../../src/modules/agenda/storage/agenda-repository.js";
import { agendaSqliteModule } from "../../src/modules/agenda/storage/agenda-schema.js";
import { createNotificationService } from "../../src/notifications/domain/notification-service.js";
import { createNotificationRepository } from "../../src/notifications/storage/notification-repository.js";
import { notificationsModule } from "../../src/notifications/storage/notification-schema.js";
import { openSqliteDatabase } from "../../src/storage/sqlite-database.js";
import { ensureSqliteModules } from "../../src/storage/sqlite-modules.js";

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
  ensureSqliteModules(managed, [agendaSqliteModule, notificationsModule]);
  const signaled: string[] = [];
  const notifications = createNotificationService(createNotificationRepository(managed), {
    onChanged: (id) => signaled.push(id),
    conversation: async () => "delivered",
  });
  const repository = createAgendaRepository(managed, notifications.publishWith);
  const agenda = createAgendaService(repository, { timeZone: TIME_ZONE, now: () => NOW });
  return { managed, agenda, repository, notifications, signaled };
};

test("the agenda module registers its own tables in the schema ledger", async (t) => {
  const { managed } = await openFixture(t);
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
  const { agenda, repository } = await openFixture(t);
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

  const stored = await repository.get(created.id);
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
  const { agenda, repository } = await openFixture(t);
  const created = await agenda.create({ title: "写周报", due: { type: "date", value: "2026-12-01" } });

  const updated = await agenda.update(created.id, { title: "写月报", completed: true });
  assert.equal(updated?.title, "写月报");
  assert.equal(updated?.completedAt, NOW.toISOString());

  const abandoned = await repository.update(created.id, () => undefined);
  assert.equal(abandoned, undefined);
  const stored = await repository.get(created.id);
  assert.equal(stored?.title, "写月报");
  assert.equal(stored?.completedAt, NOW.toISOString());

  const missing = await repository.update("does-not-exist", (item) => item);
  assert.equal(missing, undefined);
});

test("deleting an item cascades to its reminders", async (t) => {
  const { managed, agenda, repository } = await openFixture(t);
  const created = await agenda.create({
    title: "取件",
    due: { type: "date", value: "2026-12-01" },
    reminders: [{ kind: "absolute", date: "2026-12-01" }],
  });
  assert.ok(await repository.remove(created.id));
  const remaining = managed.database
    .prepare("SELECT COUNT(*) AS count FROM agenda_reminders WHERE item_id = ?")
    .get(created.id) as { count: number };
  assert.equal(remaining.count, 0);
});

test("due reminders and their notifications commit or roll back together", async (t) => {
  const { managed, agenda, repository, notifications, signaled } = await openFixture(t);
  const due = (title: string) => agenda.create({
    title,
    reminders: [{ kind: "absolute", at: "2026-10-31T10:00Z" }],
  });
  const first = await due("先吃药");
  const second = await due("再取件");
  const historic = await due("升级前已触发");
  const reminderId = first.reminders[0]!.id;
  managed.database.prepare("UPDATE agenda_reminders SET status = 'triggered', triggered_at = ? WHERE item_id = ?")
    .run(NOW.toISOString(), historic.id);
  managed.database.exec(`CREATE TRIGGER reject_second_notice BEFORE INSERT ON notifications_records
    WHEN EXISTS (SELECT 1 FROM notifications_records)
    BEGIN SELECT RAISE(ABORT, 'test notification write failure'); END`);

  await assert.rejects(agenda.sweepDue(), /test notification write failure/);
  for (const item of [first, second]) assert.equal((await repository.get(item.id))?.reminders[0]?.status, "pending");
  assert.deepEqual(notifications.list(0, 10).notifications, []);
  assert.deepEqual(signaled, []);

  managed.database.exec("DROP TRIGGER reject_second_notice");
  const [triggered, extra] = await Promise.all([agenda.sweepDue(), agenda.sweepDue()]);
  assert.equal(triggered.length, 2);
  assert.deepEqual(extra, []);
  const initial = notifications.list(0, 10).notifications;
  assert.deepEqual(new Set(initial.map((notice) => notice.target)), new Set([
    { kind: "agenda_item", itemId: first.id }, { kind: "agenda_item", itemId: second.id },
  ]));
  assert.deepEqual(signaled, initial.map((notice) => notice.id));
  assert.equal((await repository.get(first.id))?.reminders[0]?.triggeredAt, NOW.toISOString());

  await agenda.replaceReminder(first.id, reminderId, { kind: "absolute", at: "2026-10-31T10:00Z" });
  assert.equal((await agenda.sweepDue())[0]?.reminder.id, reminderId);
  const [again] = notifications.list(initial.at(-1)!.revision, 10).notifications;
  assert.ok(again);
  assert.equal(again.body, first.title);
  assert.equal(again.occurredAt, NOW.toISOString());
  assert.notEqual(again.sourceId, initial.find((notice) => notice.body === first.title)?.sourceId);
});

test("invalid stored agenda data is rejected instead of being repaired", async (t) => {
  const { managed, agenda, repository } = await openFixture(t);
  const created = await agenda.create({ title: "坏数据", due: { type: "date", value: "2026-12-01" } });
  managed.database
    .prepare("UPDATE agenda_items SET due = ? WHERE id = ?")
    .run(JSON.stringify({ type: "date", value: "2026-02-30" }), created.id);
  await assert.rejects(() => repository.list());
});


test("the agenda deletion route removes the item and its pending reminders", async (t) => {
  const { agenda, managed } = await openFixture(t);
  const item = await agenda.create({ title: "待删除事项", reminders: [{ kind: "absolute", at: "2099-01-01T09:00:00Z" }] });
  const app = createAgendaRoutes({ agenda });
  const path = `/api/agenda/items/${item.id}`;
  const deleted = await app.request(path, { method: "DELETE" });
  assert.equal(deleted.status, 200);
  assert.deepEqual(await deleted.json(), { ok: true });
  assert.equal((await app.request(path)).status, 404);
  assert.equal((await app.request(path, { method: "DELETE" })).status, 404);
  assert.equal(managed.database.prepare("SELECT 1 FROM agenda_reminders WHERE item_id = ?").get(item.id), undefined);
});
