import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { schedulesResponse } from "../../src/modules/jobs/http/schemas.js";
import { createConfig } from "../../src/config/load-config.js";
import { createFakeModel } from "../support/fake-model.js";
import { createService } from "../support/test-service.js";

const eventually = async <T>(read: () => Promise<T | undefined>): Promise<T> => {
  const end = Date.now() + 8_000;
  for (;;) {
    const result = await read();
    if (result !== undefined) return result;
    assert.ok(Date.now() < end, "scheduled execution did not settle");
    await delay(25);
  }
};

test("scheduled runs execute alongside chat and independently choose conversation output and notification", { timeout: 20_000 }, async (t) => {
  const model = await createFakeModel();
  const dataDir = await mkdtemp(join(tmpdir(), "pi-muse-scheduled-runs-"));
  const config = createConfig({
    server: { host: "127.0.0.1", accessKey: "test-scheduled-access" },
    runtime: { dataDir, schedulerIntervalMs: 20, runTimeoutMs: 15_000 },
    model: { baseUrl: model.baseUrl, id: "test-model", apiKey: "test-model-key" },
  });
  const pushed: string[] = [];
  const open = () => createService(config, { systemNotificationDelivery: async (notice) => {
    pushed.push(notice.id);
    return "delivered";
  } });
  let service: Awaited<ReturnType<typeof open>> | undefined;
  t.after(async () => {
    try { await service?.close(); }
    finally { await model.close(); await rm(dataDir, { recursive: true, force: true }); }
  });
  service = await open();
  const headers = { Authorization: `Bearer ${service.auth.login("test-scheduled-access")}`, "Content-Type": "application/json" };
  const { id: sessionId } = await service.sessions.create("会话 A");
  const request = (path: string, body?: object) => service!.app.request(path, body
    ? { method: "POST", headers, body: JSON.stringify(body) }
    : { headers });
  const json = async (path: string) => {
    const response = await request(path);
    assert.equal(response.status, 200, path);
    return response.json();
  };
  const dueAt = new Date(Date.now() - 60_000).toISOString();
  const long = await service.jobs.add("freeze", false, dueAt, sessionId);
  await eventually(async () => service!.scheduledRuns.latestForJob(long.id)?.status === "running" &&
    model.requests.length > 0 ? true : undefined);

  const chatId = randomUUID();
  const chat = await request("/api/conversation/run", {
    sessionId, runId: chatId, expectedRevision: "empty", message: { id: randomUUID(), content: "freeze" },
  });
  assert.equal(chat.status, 200);
  const chatEvents = chat.text();
  await eventually(async () => service!.workspaceEvents.current().some((run) => run.runId === chatId) ? true : undefined);
  const submitted = await Promise.all(["silent", "message", "notice", "message notice"].map((name) =>
    service!.jobs.add(`scheduled fixture ${name}`, false, dueAt, sessionId)));
  const completed = await eventually(async () => {
    const runs = submitted.map((job) => service!.scheduledRuns.latestForJob(job.id));
    return runs.every((run) => run?.status === "succeeded") ? runs : undefined;
  });
  assert.equal(service.scheduledRuns.latestForJob(long.id)?.status, "running");
  assert.ok(service.workspaceEvents.current().some((run) => run.runId === chatId));
  const inProgressHistory = await json(`/api/conversation?sessionId=${sessionId}`);
  assert.equal(inProgressHistory.lastRun?.runId, chatId);
  assert.ok(inProgressHistory.messages.every(({ content }: { content: string }) => !content.startsWith("会话结果")));

  const notices = await eventually(async () => {
    const result = (await json("/api/notifications")).notifications;
    return result.length === 2 && result.every((notice: { delivery: { system: string } }) => notice.delivery.system === "delivered") ? result : undefined;
  });
  assert.deepEqual(new Set(notices.map(({ title }: { title: string }) => title)), new Set(["主动通知 notice", "主动通知 message notice"]));
  assert.equal(new Set(pushed).size, 2);
  assert.ok(notices.every(({ delivery }: { delivery: { conversation: string } }) => delivery.conversation === "skipped"));
  for (const run of completed) {
    assert.ok(run);
    const detail = await json(`/api/runs/status?sessionId=${sessionId}&runId=${run.runId}`);
    assert.equal(detail.status.status, "succeeded");
    assert.ok(detail.result.startsWith("执行记录"));
    assert.equal((await request(`/api/runs/status?sessionId=main&runId=${run.runId}`)).status, 404);
  }

  const longRunId = service.scheduledRuns.latestForJob(long.id)!.runId;
  assert.deepEqual(await (await request("/api/conversation/stop", { sessionId, runId: longRunId })).json(), { stopped: true });
  await eventually(async () => service!.scheduledRuns.latestForJob(long.id)?.status === "cancelled" ? true : undefined);
  assert.ok(service.workspaceEvents.current().some((run) => run.runId === chatId));
  assert.deepEqual(await (await request("/api/conversation/stop", { sessionId, runId: chatId })).json(), { stopped: true });
  await chatEvents;
  const readOutputs = async () => {
    const { messages } = await json(`/api/conversation?sessionId=${sessionId}`);
    return messages.filter(({ content }: { content: string }) => content.startsWith("会话结果"));
  };
  const messages = await eventually(async () => {
    const results = await readOutputs();
    return results.length === 2 ? results : undefined;
  });
  assert.deepEqual(new Set(messages.map(({ content }: { content: string }) => content)), new Set(["会话结果 message", "会话结果 message notice"]));
  await service.close();
  service = await open();
  assert.equal((await readOutputs()).length, 2);
  assert.equal((await json("/api/notifications")).notifications.length, 2);
  assert.equal((await json(`/api/runs?sessionId=${sessionId}`)).runs.filter(({ source }: { source: string }) => source === "job").length, 5);
});

test("workspace schedules read their source facts and only user jobs accept job mutations", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "pi-muse-schedule-sources-"));
  const service = await createService(createConfig({ runtime: { dataDir } }));
  t.after(async () => { await service.close(); await rm(dataDir, { recursive: true, force: true }); });
  const user = await service.jobs.add("Personal task", false, "2099-01-01T00:00:00Z");
  const item = await service.agenda.create({ title: "Agenda item", reminders: [{ kind: "absolute", at: "2099-01-01T09:00:00Z" }] });
  const reminder = item.reminders[0]!;
  const headers = { Authorization: `Bearer ${service.auth.login()}`, "Content-Type": "application/json" };
  const call = (path: string, method = "GET", body?: object) => service.app.request(path, { headers, method, ...(body ? { body: JSON.stringify(body) } : {}) });
  const read = async () => {
    const response = await call("/api/schedules");
    assert.equal(response.status, 200);
    return schedulesResponse.parse(await response.json());
  };
  const first = await read();
  assert.ok(first.jobs.some(({ id, source, access }) => id === user.id && source === "user" && access === "editable"));
  const agenda = first.managed.find((row) => row.source === "agenda");
  assert.equal(agenda?.source, "agenda");
  assert.equal(agenda.access, "open_source");
  assert.equal(agenda.itemId, item.id);
  const system = first.managed.find((row) => row.source === "system");
  assert.equal(system?.access, "read_only");
  for (const id of [agenda.id, system.id]) {
    assert.equal((await call(`/api/jobs/${id}`, "PATCH", { prompt: "overwrite" })).status, 404);
    assert.equal((await call(`/api/jobs/${id}/control`, "POST", { action: "pause" })).status, 404);
    assert.equal((await call(`/api/jobs/${id}`, "DELETE")).status, 404);
  }
  const nextAt = "2099-01-02T09:00:00.000Z";
  assert.equal((await call(`/api/agenda/items/${item.id}/reminders/${reminder.id}`, "PATCH", { kind: "absolute", at: nextAt })).status, 200);
  assert.deepEqual((await read()).managed.find((row) => row.id === agenda.id), { ...agenda, fireAt: nextAt });
  assert.equal((await call(`/api/jobs/${user.id}`, "PATCH", { prompt: "Edited user task" })).status, 200);
});
