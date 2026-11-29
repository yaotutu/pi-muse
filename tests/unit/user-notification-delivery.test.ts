import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import test from "node:test";
import { createNotificationService } from "../../src/notifications/domain/notification-service.js";
import { createNotificationRepository } from "../../src/notifications/storage/notification-repository.js";
import { notificationsModule } from "../../src/notifications/storage/notification-schema.js";
import { openSqliteDatabase } from "../../src/storage/sqlite-database.js";
import { ensureSqliteModules } from "../../src/storage/sqlite-modules.js";

const until = async (check: () => boolean) => {
  const end = Date.now() + 3_000;
  while (!check()) {
    assert.ok(Date.now() < end, "notification delivery did not settle");
    await sleep(10);
  }
};

test("notification deliveries retry independently and resume from SQLite with the same identity", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pi-muse-notification-delivery-"));
  const path = join(dir, "main.sqlite");
  let database: Awaited<ReturnType<typeof openSqliteDatabase>> | undefined;
  let service: ReturnType<typeof createNotificationService> | undefined;
  const open = async () => {
    database = await openSqliteDatabase(path);
    ensureSqliteModules(database, [notificationsModule]);
    return createNotificationRepository(database);
  };
  t.after(async () => {
    await service?.close();
    await database?.close();
    await rm(dir, { recursive: true, force: true });
  });
  let clock = Date.now();
  const input = {
    kind: "agenda_reminder", strategy: "reminder", sourceId: "occurrence-1",
    title: "定时提醒", body: "提醒正文", occurredAt: new Date(clock).toISOString(),
    target: { kind: "agenda_item", itemId: randomUUID() },
  } as const;
  const changes: string[] = [];
  const conversations: string[] = [];
  const pushes: string[] = [];
  const options: Parameters<typeof createNotificationService>[1] = {
    onChanged: (id) => changes.push(id),
    conversation: async (record) => { conversations.push(record.id); return "delivered"; },
    system: async (record) => {
      pushes.push(record.id);
      assert.deepEqual(Object.keys(record).sort(), ["id", "kind", "strategy"]);
      if (pushes.length === 1) throw new Error("Transient channel failure");
      return "delivered";
    },
    now: () => clock,
    pollIntervalMs: 5,
  };
  service = createNotificationService(await open(), options);
  // @ts-expect-error 日程只使用提醒策略，且目标必须是日程事项。
  await assert.rejects(service.publish({ ...input, strategy: "conversation_only" }));
  const [first, duplicate] = await Promise.all([service.publish(input), service.publish(input)]);
  assert.deepEqual(duplicate, first);
  assert.deepEqual(changes, [first.id]);
  service.start();
  await until(() => service?.get(first.id)?.delivery.conversation === "delivered" && pushes.length > 0);
  await service.close();
  assert.deepEqual(service.get(first.id)?.delivery, { conversation: "delivered", system: "pending" });
  await database!.close();

  clock += 60_000;
  service = createNotificationService(await open(), options);
  assert.equal((await service.publish(input)).id, first.id);
  service.start();
  await until(() => service?.get(first.id)?.delivery.system === "delivered");
  assert.deepEqual(conversations, [first.id]);
  assert.deepEqual(pushes, [first.id, first.id]);
  assert.equal(service.list(first.revision, 10).notifications[0]?.id, first.id);
});
