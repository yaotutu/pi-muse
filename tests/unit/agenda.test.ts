import assert from "node:assert/strict";
import test from "node:test";
import { AgendaError } from "../../src/modules/agenda/domain/errors.js";
import { createAgendaScheduler } from "../../src/modules/agenda/domain/scheduler.js";
import { createAgendaService } from "../../src/modules/agenda/domain/service.js";
import type {
  AgendaItem,
  AgendaReminderInput,
  AgendaRepository,
  AgendaTriggeredReminder,
} from "../../src/modules/agenda/domain/types.js";
import { createAgendaRoutes } from "../../src/modules/agenda/http/agenda.js";
import type { AgendaItemDto } from "../../src/modules/agenda/http/agenda-contract.js";

const TIME_ZONE = "Asia/Shanghai";
const NOW = new Date("2026-11-01T00:00:00.000Z");

const clone = <T>(value: T): T => structuredClone(value);

/** 故意构造的非法提醒输入，用于验证领域层拒绝而不是修补。 */
const reminderInput = (value: unknown): AgendaReminderInput => value as AgendaReminderInput;

/** 内存仓储：只实现 port 语义，用来单独验证领域规则。 */
const createMemoryRepository = () => {
  const items = new Map<string, AgendaItem>();
  const repository: AgendaRepository & { items: Map<string, AgendaItem> } = {
    items,
    list: async () => [...items.values()].map(clone),
    get: async (id) => {
      const item = items.get(id);
      return item ? clone(item) : undefined;
    },
    insert: async (item) => {
      items.set(item.id, clone(item));
      return clone(item);
    },
    update: async (id, change) => {
      const current = items.get(id);
      if (!current) return undefined;
      const next = change(clone(current));
      if (!next) return undefined;
      items.set(id, clone(next));
      return clone(next);
    },
    remove: async (id) => items.delete(id),
    triggerDueReminders: async ({ fireBefore, triggeredAt }): Promise<AgendaTriggeredReminder[]> => {
      const triggered: AgendaTriggeredReminder[] = [];
      for (const item of items.values()) {
        for (const reminder of item.reminders) {
          if (reminder.status !== "pending" || reminder.fireAt > fireBefore) continue;
          reminder.status = "triggered";
          reminder.triggeredAt = triggeredAt;
          triggered.push({ itemId: item.id, reminder: clone(reminder) });
        }
      }
      return triggered;
    },
  };
  return repository;
};

const createService = (repository = createMemoryRepository()) =>
  createAgendaService(repository, { timeZone: TIME_ZONE, now: () => NOW });

const rejects = async (work: () => Promise<unknown>): Promise<AgendaError> => {
  try {
    await work();
  } catch (error) {
    assert.ok(error instanceof AgendaError, `expected AgendaError, got ${String(error)}`);
    assert.equal(error.code, "INVALID_INPUT");
    return error;
  }
  assert.fail("expected the call to be rejected");
};

test("time values keep explicit ISO and convert local times with the server time zone", async () => {
  const agenda = createService();

  const local = await agenda.create({
    title: "本地时刻",
    schedule: { type: "time", start: "2026-12-01T09:00" },
  });
  assert.equal(local.schedule?.start, "2026-12-01T01:00:00.000Z");
  assert.equal(local.schedule?.timeZone, TIME_ZONE);

  const explicit = await agenda.create({
    title: "带偏移时刻",
    schedule: { type: "time", start: "2026-12-01T09:00:00+08:00" },
    due: { type: "time", value: "2026-12-02T18:30:00+08:00" },
  });
  assert.equal(explicit.schedule?.start, "2026-12-01T09:00:00+08:00");
  assert.equal(explicit.schedule?.timeZone, undefined);
  assert.equal(explicit.due?.value, "2026-12-02T18:30:00+08:00");

  const wholeDay = await agenda.create({
    title: "自然日",
    schedule: { type: "date", start: "2026-12-01", end: "2026-12-03" },
    due: { type: "date", value: "2026-12-05" },
  });
  assert.deepEqual(wholeDay.schedule, { type: "date", start: "2026-12-01", end: "2026-12-03" });
  assert.deepEqual(wholeDay.due, { type: "date", value: "2026-12-05" });
});

test("reminders default to 09:00 and relative reminders follow their anchor", async () => {
  const agenda = createService();
  const item = await agenda.create({
    title: "买牛奶",
    schedule: { type: "time", start: "2026-12-01T09:00" },
    due: { type: "time", value: "2026-12-01T18:00" },
    reminders: [
      { kind: "absolute", date: "2026-12-02" },
      { kind: "before_start", offsetMinutes: 60 },
      { kind: "before_due", offsetMinutes: 30 },
    ],
  });

  assert.equal(item.reminders.length, 3);
  assert.equal(item.reminders[0]?.fireAt, "2026-12-02T01:00:00.000Z");
  assert.equal(item.reminders[0]?.at, "2026-12-02T01:00:00.000Z");
  assert.equal(item.reminders[0]?.offsetMinutes, undefined);
  assert.equal(item.reminders[1]?.fireAt, "2026-12-01T00:00:00.000Z");
  assert.equal(item.reminders[1]?.offsetMinutes, 60);
  assert.equal(item.reminders[1]?.at, undefined);
  assert.equal(item.reminders[2]?.fireAt, "2026-12-01T09:30:00.000Z");
  assert.equal(item.reminders[2]?.offsetMinutes, 30);
  assert.ok(item.reminders.every((reminder) => reminder.status === "pending"));
  assert.ok(item.reminders.every((reminder) => reminder.triggeredAt === null));
});

test("an item can carry only an absolute reminder without any schedule or due", async () => {
  const agenda = createService();
  const item = await agenda.create({
    title: "给妈妈打电话",
    reminders: [{ kind: "absolute", date: "2026-12-02", time: "20:00" }],
  });
  assert.equal(item.schedule, null);
  assert.equal(item.due, null);
  assert.equal(item.reminders.length, 1);
  assert.equal(item.reminders[0]?.fireAt, "2026-12-02T12:00:00.000Z");

  // 相对提醒仍然需要锚点。
  await rejects(() => agenda.addReminder(item.id, { kind: "before_due", offsetMinutes: 10 }));
  await rejects(() => agenda.addReminder(item.id, { kind: "before_start", offsetMinutes: 10 }));

  // 只挂提醒的条目仍然能按提醒所在自然日查到。
  assert.deepEqual(
    (await agenda.list({ from: "2026-12-02", to: "2026-12-03" })).map((entry) => entry.id),
    [item.id],
  );
});

test("millisecond ISO timestamps and client local timestamps round trip", async () => {
  const agenda = createService();
  // 服务端返回的 UTC ISO（带毫秒）可以原样回传。
  const echoed = await agenda.create({
    title: "回传",
    schedule: { type: "time", start: "2026-12-01T01:00:00.000Z" },
  });
  assert.equal(echoed.schedule?.start, "2026-12-01T01:00:00.000Z");

  // 客户端 DateTime.toIso8601String() 的本地形态（带毫秒、无偏移）。
  const local = await agenda.create({
    title: "客户端本地时刻",
    schedule: { type: "time", start: "2026-12-01T09:00:00.000" },
  });
  assert.equal(local.schedule?.start, "2026-12-01T01:00:00.000Z");
  assert.equal(local.schedule?.timeZone, TIME_ZONE);

  // 客户端 UTC 形态（带毫秒、以 Z 结尾）。
  const utc = await agenda.create({
    title: "客户端 UTC 时刻",
    due: { type: "time", value: "2026-12-01T01:00:00.000Z" },
  });
  assert.equal(utc.due?.value, "2026-12-01T01:00:00.000Z");
});

test("invalid agenda input is rejected instead of being repaired", async () => {
  const agenda = createService();
  await rejects(() => agenda.create({ title: "   " }));
  await rejects(() => agenda.create({
    title: "坏日期",
    schedule: { type: "date", start: "2026-02-30" },
  }));
  await rejects(() => agenda.create({
    title: "倒挂安排",
    schedule: { type: "date", start: "2026-12-03", end: "2026-12-01" },
  }));
  await rejects(() => agenda.create({
    title: "坏时刻",
    schedule: { type: "time", start: "2026-12-01T25:00" },
  }));

  const anchored = await agenda.create({ title: "只有截止", due: { type: "date", value: "2026-12-01" } });
  await rejects(() => agenda.addReminder(anchored.id, { kind: "before_start", offsetMinutes: 10 }));
  await rejects(() => agenda.addReminder(anchored.id, reminderInput({
    kind: "absolute",
    date: "2026-12-01",
    at: "2026-12-01T09:00:00Z",
  })));
  await rejects(() => agenda.addReminder(anchored.id, { kind: "absolute", date: "2026-12-01", time: "24:00" }));
  await rejects(() => agenda.addReminder(anchored.id, { kind: "before_due", offsetMinutes: -5 }));
  await rejects(() => agenda.addReminder(anchored.id, { kind: "before_due", offsetMinutes: 1.5 }));
});

test("completing an item cancels pending reminders and re-opening does not revive them", async () => {
  const agenda = createService();
  const item = await agenda.create({
    title: "交房租",
    due: { type: "date", value: "2026-12-01" },
    reminders: [{ kind: "absolute", date: "2026-12-01" }],
  });
  const reminderId = item.reminders[0]!.id;

  const completed = await agenda.update(item.id, { completed: true });
  assert.equal(completed?.completedAt, NOW.toISOString());
  assert.equal(completed?.reminders[0]?.status, "cancelled");

  const reopened = await agenda.update(item.id, { completed: false });
  assert.equal(reopened?.completedAt, null);
  assert.equal(reopened?.reminders[0]?.status, "cancelled");

  const cancelled = await agenda.cancelReminder(item.id, reminderId);
  assert.equal(cancelled?.reminders[0]?.status, "cancelled");
});

test("moving a due date re-computes waiting reminders and clearing it cancels them", async () => {
  const agenda = createService();
  const item = await agenda.create({
    title: "体检",
    due: { type: "time", value: "2026-12-01T09:00" },
    reminders: [{ kind: "before_due", offsetMinutes: 60 }],
  });
  assert.equal(item.reminders[0]?.fireAt, "2026-12-01T00:00:00.000Z");

  const moved = await agenda.update(item.id, { due: { type: "time", value: "2026-12-03T09:00" } });
  assert.equal(moved?.reminders[0]?.fireAt, "2026-12-03T00:00:00.000Z");
  assert.equal(moved?.reminders[0]?.status, "pending");

  const cleared = await agenda.update(item.id, { due: null });
  assert.equal(cleared?.due, null);
  assert.equal(cleared?.reminders[0]?.status, "cancelled");
});

test("pinning only happens on explicit request", async () => {
  const agenda = createService();
  const item = await agenda.create({ title: "读论文" });
  assert.equal(item.pinnedAt, null);

  const pinned = await agenda.update(item.id, { pinned: true });
  assert.equal(pinned?.pinnedAt, NOW.toISOString());

  const repinned = await agenda.update(item.id, { pinned: true });
  assert.equal(repinned?.pinnedAt, NOW.toISOString());

  const unpinned = await agenda.update(item.id, { pinned: false });
  assert.equal(unpinned?.pinnedAt, null);
});

test("list filters by status, keyword and calendar range", async () => {
  const agenda = createService();
  const dated = await agenda.create({
    title: "买菜",
    due: { type: "date", value: "2026-12-01" },
    reminders: [{ kind: "absolute", date: "2026-12-05" }],
  });
  const undated = await agenda.create({ title: "整理房间" });
  const done = await agenda.create({ title: "寄快递", due: { type: "date", value: "2026-12-02" } });
  await agenda.update(done.id, { completed: true });

  assert.deepEqual((await agenda.list()).map((item) => item.id), [dated.id, undated.id]);
  assert.deepEqual(
    (await agenda.list({ status: "all" })).map((item) => item.id),
    [dated.id, done.id, undated.id],
  );
  assert.deepEqual(
    (await agenda.list({ status: "completed" })).map((item) => item.id),
    [done.id],
  );
  assert.deepEqual(
    (await agenda.list({ q: "房间" })).map((item) => item.id),
    [undated.id],
  );
  // 提醒所在自然日也算覆盖范围：12-05 的提醒命中 12-05 起的区间。
  assert.deepEqual(
    (await agenda.list({ status: "all", from: "2026-12-05", to: "2026-12-06" })).map((item) => item.id),
    [dated.id],
  );
  assert.deepEqual(
    (await agenda.list({ status: "all", from: "2026-12-02", to: "2026-12-05" })).map((item) => item.id),
    [done.id],
  );
  await rejects(() => agenda.list({ from: "2026-12-05", to: "2026-12-01" }));
  await rejects(() => agenda.list({ from: "2026-13-01" }));
});

test("calendar ranges include the middle of an item and use the instance day for instants", async () => {
  const agenda = createService();
  const trip = await agenda.create({ title: "旅行", schedule: { type: "date", start: "2026-12-01", end: "2026-12-04" } });
  const call = await agenda.create({ title: "通话", schedule: { type: "time", start: "2026-12-01T18:00:00-05:00", timeZone: "America/New_York" } });
  assert.deepEqual((await agenda.list({ from: "2026-12-02", to: "2026-12-03" })).map((item) => item.id), [trip.id, call.id]);
  assert.deepEqual((await agenda.list({ from: "2026-12-05" })), []);
});

test("the due sweep records triggered reminders and leaves the rest pending", async () => {
  const repository = createMemoryRepository();
  let clock = new Date("2026-12-01T00:00:00.000Z");
  const agenda = createAgendaService(repository, { timeZone: TIME_ZONE, now: () => clock });
  const item = await agenda.create({
    title: "吃药",
    due: { type: "date", value: "2026-12-01" },
    reminders: [{ kind: "absolute", date: "2026-12-01" }],
  });

  clock = new Date("2026-12-01T01:00:00.000Z");
  const triggered = await agenda.sweepDue();
  assert.equal(triggered.length, 1);
  assert.equal(triggered[0]?.itemId, item.id);
  assert.equal(triggered[0]?.reminder.status, "triggered");
  assert.equal(triggered[0]?.reminder.triggeredAt, clock.toISOString());

  const stored = await repository.get(item.id);
  assert.equal(stored?.reminders[0]?.status, "triggered");
  assert.equal(stored?.reminders[0]?.triggeredAt, clock.toISOString());

  // 第二次扫描不会重复触发同一条提醒。
  assert.deepEqual(await agenda.sweepDue(), []);
});

test("the scheduler sweeps on its interval and stops after close", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let sweeps = 0;
  const scheduler = createAgendaScheduler({
    sweepDue: async () => {
      sweeps++;
      return [];
    },
  }, { pollIntervalMs: 1000 });

  scheduler.start();
  scheduler.start();
  // 启动即补扫一次，不等第一个间隔。
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sweeps, 1);

  t.mock.timers.tick(1000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sweeps, 2);

  t.mock.timers.tick(1000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sweeps, 3);

  const closed = scheduler.close();
  assert.equal(scheduler.close(), closed);
  await closed;
  t.mock.timers.tick(5000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sweeps, 3);
});

test("HTTP surface creates, edits and cancels agenda reminders", async () => {
  const agenda = createService();
  const app = createAgendaRoutes({ agenda });

  const created = await app.request("/api/agenda/items", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: "取快递",
      notes: "楼下",
      due: { type: "date", value: "2026-12-01" },
    }),
  });
  assert.equal(created.status, 201);
  const item = (await created.json()) as AgendaItemDto;
  assert.equal(item.title, "取快递");
  assert.equal(item.notes, "楼下");
  assert.equal(item.pinnedAt, null);
  assert.deepEqual(item.reminders, []);

  const list = await app.request("/api/agenda/items?status=open&q=快递");
  assert.equal(list.status, 200);
  const listed = (await list.json()) as { items: AgendaItemDto[] };
  assert.equal(listed.items.length, 1);
  assert.equal(listed.items[0]?.id, item.id);

  const invalid = await app.request("/api/agenda/items", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "", extra: true }),
  });
  assert.equal(invalid.status, 400);

  const reminder = await app.request(`/api/agenda/items/${item.id}/reminders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "before_due", offsetMinutes: 60 }),
  });
  assert.equal(reminder.status, 200);
  const withReminder = (await reminder.json()) as AgendaItemDto;
  assert.equal(withReminder.reminders.length, 1);
  assert.equal(withReminder.reminders[0]?.fireAt, "2026-11-30T15:00:00.000Z");

  const reminderId = withReminder.reminders[0]!.id;
  const replaced = await app.request(`/api/agenda/items/${item.id}/reminders/${reminderId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "absolute", date: "2026-12-02" }),
  });
  assert.equal(replaced.status, 200);
  const replacedItem = (await replaced.json()) as AgendaItemDto;
  assert.equal(replacedItem.reminders[0]?.id, reminderId);
  assert.equal(replacedItem.reminders[0]?.kind, "absolute");
  assert.equal(replacedItem.reminders[0]?.offsetMinutes, undefined);

  const cancelled = await app.request(`/api/agenda/items/${item.id}/reminders/${reminderId}`, {
    method: "DELETE",
  });
  assert.equal(cancelled.status, 200);
  const cancelledItem = (await cancelled.json()) as AgendaItemDto;
  assert.equal(cancelledItem.reminders[0]?.status, "cancelled");

  const missing = await app.request("/api/agenda/items/does-not-exist");
  assert.equal(missing.status, 404);
});
