import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createService } from "../support/test-service.js";
import { createConfig } from "../../src/config/load-config.js";
import { deleteMemoryResponse, memoriesResponse, memoryItem } from "../../src/modules/memory/http/schemas.js";

const createFixture = async (t: TestContext) => {
  const dataDir = await mkdtemp(join(tmpdir(), "personal-bot-memories-int-"));
  let service: Awaited<ReturnType<typeof createService>> | undefined;
  t.after(async () => {
    try {
      await service?.close();
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });
  service = await createService(
    createConfig({
      schemaVersion: 1,
      server: {},
      model: { baseUrl: "http://127.0.0.1:9/v1", id: "test-model", apiKey: "k" },
      runtime: {
        dataDir,
        runTimeoutMs: 5000,
        schedulerIntervalMs: 60000,
      },
    }),
  );
  const token = service.auth.login()!;
  const request = async (path: string, options: RequestInit = {}) => {
    const headers = new Headers(options.headers);
    if (!headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
    if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    return service!.app.request(path, { ...options, headers });
  };
  return { service, request, dataDir };
};

test("memories REST API: CRUD lifecycle, query parameters, sorting, limits and snapshot decoupling", async (t) => {
  const { request } = await createFixture(t);

  // 1. 未登录鉴权保护
  const unauth = await request("/api/memories", { headers: { Authorization: "" } });
  assert.equal(unauth.status, 401);

  // 2. 初始列表为空
  const initial = await request("/api/memories");
  assert.equal(initial.status, 200);
  const initialData = memoriesResponse.parse(await initial.json());
  assert.deepEqual(initialData.memories, []);

  // 3. 快照解耦验证：GET /api/identity 中不再包含 memories
  const snapshotRes = await request("/api/identity");
  assert.equal(snapshotRes.status, 200);
  const snapshot = await snapshotRes.json();
  assert.equal(Object.hasOwn(snapshot, "memories"), false);

  // 4. 旧接口废弃验证：GET/POST /api/agent/memories 返回 404
  assert.equal((await request("/api/agent/memories")).status, 404);
  assert.equal((await request("/api/agent/memories", { method: "POST", body: JSON.stringify({ text: "a" }) })).status, 404);

  // 5. POST /api/memories 新增记忆
  const addRes1 = await request("/api/memories", {
    method: "POST",
    body: JSON.stringify({ text: "用户喜欢喝美式咖啡", source: "Web UI" }),
  });
  assert.equal(addRes1.status, 200);
  const mem1 = memoryItem.parse(await addRes1.json());
  assert.equal(mem1.text, "用户喜欢喝美式咖啡");
  assert.equal(mem1.source, "Web UI");
  assert.ok(mem1.id);
  assert.ok(mem1.createdAt);
  assert.ok(mem1.updatedAt);

  const addRes2 = await request("/api/memories", {
    method: "POST",
    body: JSON.stringify({ text: "用户每周跑步三次" }),
  });
  assert.equal(addRes2.status, 200);
  const mem2 = memoryItem.parse(await addRes2.json());
  assert.equal(mem2.text, "用户每周跑步三次");
  assert.equal(mem2.source, "Web UI"); // 默认 Web UI

  // 校验参数校验：空文本 400
  assert.equal((await request("/api/memories", { method: "POST", body: JSON.stringify({ text: "   " }) })).status, 400);
  assert.equal((await request("/api/memories", { method: "POST", body: JSON.stringify({}) })).status, 400);

  // 6. GET /api/memories/:id 单项详情
  const detailRes = await request(`/api/memories/${mem1.id}`);
  assert.equal(detailRes.status, 200);
  assert.deepEqual(memoryItem.parse(await detailRes.json()), mem1);
  assert.equal((await request("/api/memories/non-existent-id")).status, 404);

  // 7. GET /api/memories 列表检索
  // 7.1 无参数：返回全部，默认按 updatedAt 降序
  const listAll = memoriesResponse.parse(await (await request("/api/memories")).json());
  assert.equal(listAll.memories.length, 2);
  assert.deepEqual(listAll.memories.map((m) => m.id), [mem2.id, mem1.id]);

  // 7.2 关键词过滤 q
  const searchRes = memoriesResponse.parse(await (await request("/api/memories?q=咖啡")).json());
  assert.equal(searchRes.memories.length, 1);
  assert.equal(searchRes.memories[0].id, mem1.id);

  const searchMiss = memoriesResponse.parse(await (await request("/api/memories?q=不存在的内容")).json());
  assert.equal(searchMiss.memories.length, 0);

  // 7.3 排序与方向：sort=createdAt&order=asc
  const sortAsc = memoriesResponse.parse(await (await request("/api/memories?sort=createdAt&order=asc")).json());
  assert.deepEqual(sortAsc.memories.map((m) => m.id), [mem1.id, mem2.id]);

  // 7.4 limit
  const limitRes = memoriesResponse.parse(await (await request("/api/memories?q=用户&limit=1")).json());
  assert.equal(limitRes.memories.length, 1);

  // 7.5 非法查询参数返回 400
  assert.equal((await request("/api/memories?extra=1")).status, 400);
  assert.equal((await request("/api/memories?limit=99")).status, 400);
  assert.equal((await request("/api/memories?sort=invalid")).status, 400);
  assert.equal((await request("/api/memories?order=invalid")).status, 400);
  assert.equal((await request("/api/memories?q=a&q=b")).status, 400);

  const path = `/api/memories/${mem1.id}`;
  const expectedVersion = { updatedAt: mem1.updatedAt, text: mem1.text };
  const mutate = (method: "PATCH" | "DELETE", body?: object, target = path) =>
    request(target, { method, body: body === undefined ? undefined : JSON.stringify(body) });

  for (const [method, body] of [["PATCH", { text: "new" }], ["DELETE", undefined]] as const) {
    const response = await mutate(method, body);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, "INVALID_REQUEST");
  }
  assert.equal((await mutate("DELETE", { expectedVersion: { text: mem1.text } })).status, 400);
  assert.equal((await mutate("PATCH", { text: "", expectedVersion })).status, 400);
  assert.equal((await mutate("PATCH", { text: "new", expectedVersion }, "/api/memories/non-existent-id")).status, 404);

  // 同一个版本并发编辑时，只有先获得写队列的一方成功。
  const results = await Promise.all([
    mutate("PATCH", { text: "用户喜欢喝手冲咖啡", expectedVersion }),
    mutate("PATCH", { text: "用户喜欢喝茶", expectedVersion }),
  ]);
  assert.deepEqual(results.map((response) => response.status).sort(), [200, 409]);
  const patched = memoryItem.parse(await results.find((response) => response.status === 200)!.json());
  const rejected = results.find((response) => response.status === 409)!;
  assert.equal((await rejected.json()).code, "MEMORY_VERSION_CONFLICT");
  assert.equal(patched.id, mem1.id);
  assert.equal(patched.source, mem1.source);
  assert.equal(patched.createdAt, mem1.createdAt);

  const staleRetry = await mutate("PATCH", { text: patched.text, expectedVersion });
  assert.equal(staleRetry.status, 409);
  assert.equal((await staleRetry.json()).code, "MEMORY_VERSION_CONFLICT");

  // 两个字段都必须精确匹配，即使另一个字段已经是当前版本。
  for (const staleVersion of [
    { updatedAt: patched.updatedAt, text: mem1.text },
    { updatedAt: "2000-01-01T00:00:00.000Z", text: patched.text },
  ]) {
    const response = await mutate("DELETE", { expectedVersion: staleVersion });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, "MEMORY_VERSION_CONFLICT");
  }
  assert.deepEqual(await (await request(path)).json(), patched);

  const deleteBody = { expectedVersion: { updatedAt: patched.updatedAt, text: patched.text } };
  const delRes = await mutate("DELETE", deleteBody);
  assert.equal(delRes.status, 200);
  assert.deepEqual(deleteMemoryResponse.parse(await delRes.json()), { ok: true, id: mem1.id });
  assert.equal((await mutate("DELETE", deleteBody)).status, 404);
  assert.equal((await request(path)).status, 404);

  // 列表仅剩 mem2
  const finalList = memoriesResponse.parse(await (await request("/api/memories")).json());
  assert.equal(finalList.memories.length, 1);
  assert.equal(finalList.memories[0].id, mem2.id);
});
