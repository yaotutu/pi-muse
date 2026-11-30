import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { createConfig } from "../../src/config/load-config.js";
import { recordListSchema, recordSchema } from "../../src/modules/health/http/health-contract.js";
import { sseEventSchema } from "../../src/conversation/http/sse-events-contract.js";
import { createFakeModel } from "../support/fake-model.js";
import { createService } from "../support/test-service.js";

const setup = async (t: import("node:test").TestContext, modelBaseUrl = "http://127.0.0.1:1/v1") => {
  const dataDir = await mkdtemp(join(tmpdir(), "pi-muse-health-"));
  const config = createConfig({
    server: { host: "127.0.0.1", accessKey: "health-fixture-token" },
    runtime: { dataDir },
    model: { baseUrl: modelBaseUrl, id: "test-model", apiKey: "test-key" },
  });
  let service: Awaited<ReturnType<typeof createService>> | undefined;
  t.after(async () => {
    try { await service?.close(); } finally { await rm(dataDir, { recursive: true, force: true }); }
  });
  const start = async () => {
    service = await createService(config);
    return service;
  };
  const request = (path: string, method = "GET", body?: object) => service!.app.request(path, {
    method,
    headers: { Authorization: `Bearer ${service!.auth.login("health-fixture-token")}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { start, request };
};

const profilePath = "/api/health/profile";
const recordsPath = "/api/health/records";

test("health API persists typed records and profile separately from generic SQL", async (t) => {
  const { start, request } = await setup(t);
  const service = await start();
  assert.equal((await service.app.request("/api/health")).status, 200);
  assert.equal((await service.app.request(profilePath)).status, 401);
  assert.deepEqual(await (await request(profilePath)).json(), {});
  const events: string[] = [];
  service.workspaceEvents.subscribe({ notify: (event) => {
    if (event.event === "health_updated") {
      assert.deepEqual(event, { event: "health_updated" });
      events.push(event.event);
    }
  }, close: () => {} });

  const [height, notes] = await Promise.all([
    request(profilePath, "PATCH", { heightCm: 168 }),
    request(profilePath, "PATCH", { birthDate: "2000-02-29", notes: "note" }),
  ]);
  assert.equal(height.status, 200);
  assert.equal(notes.status, 200);
  const cleared = await request(profilePath, "PATCH", { notes: null });
  assert.equal(cleared.headers.get("Cache-Control"), "no-store");
  const expectedProfile = { heightCm: 168, birthDate: "2000-02-29" };
  assert.deepEqual(await cleared.json(), expectedProfile);
  assert.equal((await request(profilePath, "PATCH", { birthDate: "2001-02-29" })).status, 400);
  assert.equal(events.length, 3);

  const create = async (kind: string, details: object, occurredAt = "2026-07-01T21:00:00-04:00") => {
    const result = await request(recordsPath, "POST", { kind, details, occurredAt, title: kind });
    assert.equal(result.status, 201);
    return recordSchema.parse(await result.json());
  };
  const diet = await create("diet", { caloriesKcal: 200 });
  assert.equal(diet.occurredAt, "2026-07-02T01:00:00.000Z");
  const symptom = await create("symptom", { severity: 2, resolved: false, relatedRecordId: diet.id });
  const body = await create("body", { weightKg: 67, bodyFatPercent: 23 }, "2026-07-01T20:00:00Z");
  const symptomPath = `${recordsPath}/${symptom.id}`;
  const expectedVersion = symptom.version;
  assert.equal(expectedVersion, 1);
  assert.equal((await request(symptomPath, "PATCH", { title: "unversioned" })).status, 400);
  assert.equal((await request(symptomPath, "PATCH", { expectedVersion, kind: "body" })).status, 400);
  assert.equal((await request(symptomPath, "PATCH", { expectedVersion, details: { volumeMl: 200 } })).status, 400);
  assert.equal((await request(symptomPath, "PATCH", { expectedVersion, details: { relatedRecordId: body.id } })).status, 400);
  assert.equal(events.length, 6);
  const edit = { expectedVersion, details: { resolved: true, relatedRecordId: diet.id } };
  const writes = await Promise.all([
    request(symptomPath, "PATCH", edit),
    request(symptomPath, "PATCH", edit),
  ]);
  assert.deepEqual(writes.map(({ status }) => status).sort(), [200, 409]);
  const patched = recordSchema.parse(await writes.find(({ status }) => status === 200)!.json());
  assert.equal(patched.version, 2);
  assert.equal((await writes.find(({ status }) => status === 409)!.json() as { code: string }).code, "HEALTH_RECORD_CONFLICT");
  assert.deepEqual(patched.details, { resolved: true, relatedRecordId: diet.id });
  const list = await request(`${recordsPath}?from=2026-07-02&to=2026-07-03&kind=symptom`);
  assert.deepEqual(recordListSchema.parse(await list.json()).records, [patched]);
  assert.equal((await request(`${recordsPath}?kind=diet&kind=body`)).status, 400);
  assert.equal((await request(`${recordsPath}?from=2026-07-03&to=2026-07-02`)).status, 400);
  const removed = await request(`${recordsPath}/${diet.id}`, "DELETE");
  assert.equal(removed.status, 204);
  assert.equal(await removed.text(), "");
  assert.equal((await request(`${recordsPath}/${diet.id}`, "DELETE")).status, 404);
  const staleAfterUnlink = await request(symptomPath, "PATCH", { expectedVersion: patched.version, title: "stale" });
  assert.equal(staleAfterUnlink.status, 409);
  assert.equal(events.length, 8);

  assert.deepEqual(await service.database.execute({ action: "list" }), { databases: [{ name: "main", default: true }] });
  await assert.rejects(service.database.execute({ action: "execute", sql: "SELECT * FROM health_records" }));
  await assert.rejects(service.database.execute({ action: "execute", sql: "DELETE FROM health_records" }));
  await assert.rejects(service.database.execute({ action: "execute", sql: "ATTACH DATABASE ? AS health", params: [service.layout.healthDatabaseFile] }));
  await service.close();
  await start();
  assert.deepEqual(await (await request(profilePath)).json(), expectedProfile);
  const reloaded = recordSchema.parse(await (await request(symptomPath)).json());
  assert.equal(reloaded.version, 3);
  assert.deepEqual(reloaded.details, { resolved: true });
  assert.deepEqual(recordListSchema.parse(await (await request(recordsPath)).json()).records, [reloaded, body]);
});

test("health migrates existing records to version 1 without discarding their data", async (t) => {
  const { start, request } = await setup(t);
  const service = await start();
  const before = recordSchema.parse(await (await request(recordsPath, "POST", {
    kind: "water", title: "water", occurredAt: "2026-11-30T00:00:00Z", details: { volumeMl: 300 },
  })).json());
  await service.close();

  const db = new DatabaseSync(service.layout.healthDatabaseFile);
  try {
    db.exec(`ALTER TABLE health_records DROP COLUMN version;
      UPDATE app_schema_migrations SET version = 1 WHERE module = 'health';`);
  } finally {
    db.close();
  }

  await start();
  const path = `${recordsPath}/${before.id}`;
  assert.deepEqual(recordSchema.parse(await (await request(path)).json()), before);
  const patched = await request(path, "PATCH", { expectedVersion: 1, title: "updated" });
  assert.equal(patched.status, 200);
  assert.equal(recordSchema.parse(await patched.json()).version, 2);
});

test("health registers a typed reference reader and a payload-free event in OpenAPI", async (t) => {
  const { start, request } = await setup(t);
  await start();
  const spec = await (await request("/openapi.json")).json() as {
    paths: Record<string, Record<string, { responses: Record<string, object>; [key: string]: unknown }>>;
    "x-business-references": Record<string, unknown>;
  };
  assert.deepEqual(spec["x-business-references"].health_record, {
    moduleId: "health", operationId: "getHealthRecord", path: "/api/health/records/{id}", idParameter: "id",
  });
  assert.ok(spec.paths[recordsPath]?.post?.responses["201"]);
  assert.ok(spec.paths[`${recordsPath}/{id}`]?.patch?.responses["409"]);
  const removed = spec.paths[`${recordsPath}/{id}`]?.delete?.responses["204"];
  assert.ok(removed && !("content" in removed));
  const stream = spec.paths["/api/events"]?.get?.responses["200"] as {
    "x-sse-events": Record<string, { schema: { properties: Record<string, unknown> } }>;
  };
  assert.deepEqual(Object.keys(stream["x-sse-events"].health_updated!.schema.properties), ["instanceId"]);
});


for (const { kind, phrase, details } of [
  { kind: "water", phrase: "饮水 300 毫升", details: { volumeMl: 300 } },
  { kind: "body", phrase: "体重68.4公斤", details: { weightKg: 68.4 } },
  { kind: "sleep", phrase: "共睡 7小时30分钟", details: { durationMinutes: 450 } },
]) {
  test(`health chat links the natural ${kind} confirmation without the stored title`, async (t) => {
    const model = await createFakeModel();
    t.after(() => model.close());
    const { start, request } = await setup(t, model.baseUrl);
    await start();
    const history = await (await request("/api/conversation")).json() as { revision: string };
    const response = await request("/api/conversation/run", "POST", {
      runId: `health-chat-${kind}`, expectedRevision: history.revision,
      message: { id: `health-message-${kind}`, content: `HEALTH-CHAT-FIXTURE ${kind}` },
    });
    assert.equal(response.status, 200);
    const events = (await response.text()).split("\n").filter((line) => line.startsWith("data: "))
      .map((line) => sseEventSchema.parse(JSON.parse(line.slice(6))));
    const update = events.find((event) => event.type === "CUSTOM" && event.name === "business_references");
    assert.ok(update);
    assert.equal(events.at(-1)?.type, "RUN_FINISHED");
    const [reference] = update.value.references;
    assert.equal(reference?.kind, "health_record");
    assert.equal(reference.text, phrase);
    assert.equal(update.value.content, `已记录${phrase}。`);
    assert.equal(update.value.content.slice(reference.start, reference.end), phrase);
    const saved = recordSchema.parse(await (await request(`${recordsPath}/${reference.id}`)).json());
    assert.equal(saved.kind, kind);
    assert.equal(saved.title, "健康引用测试");
    assert.deepEqual(saved.details, details);
    const after = await (await request("/api/conversation")).json() as { messages: { id: string; references?: unknown }[] };
    assert.deepEqual(after.messages.find(({ id }) => id === update.value.messageId)?.references, update.value.references);
  });
}
