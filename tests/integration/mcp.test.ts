import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createService } from "../../src/bootstrap/create-service.js";
import { createConfig } from "../../src/config/load-config.js";
import { createFakeModel } from "../support/fake-model.js";
import { createTestClient } from "../support/http-client.js";

test("integration: MCP HTTP CRUD, secret redaction, direct model execution, and run step recording", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "pi-muse-mcp-int-"));
  const model = await createFakeModel();
  let service: Awaited<ReturnType<typeof createService>> | undefined;
  t.after(async () => {
    await service?.close();
    await model.close();
    await rm(dataDir, { recursive: true, force: true });
  });

  const echoScript = join(dataDir, "echo-mcp.mjs");
  await writeFile(
    echoScript,
    `
import { createInterface } from "node:readline";
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.id === undefined) return;
  if (msg.method === "initialize") {
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        protocolVersion: msg.params?.protocolVersion ?? "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "int-echo", version: "1.0.0" },
        instructions: "Echo tool for integration testing",
      },
    }) + "\\n");
    return;
  }
  if (msg.method === "tools/list") {
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        tools: [{
          name: "echo",
          description: "Echo message",
          inputSchema: {
            type: "object",
            properties: { message: { type: "string" } },
            required: ["message"],
          },
        }],
      },
    }) + "\\n");
    return;
  }
  if (msg.method === "tools/call") {
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        content: [{ type: "text", text: "MCP_RESULT:" + (msg.params?.arguments?.message ?? "") }],
      },
    }) + "\\n");
    return;
  }
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: {} }) + "\\n");
});
`,
    "utf8",
  );

  service = await createService(
    createConfig({
      schemaVersion: 1,
      server: { accessKey: "mcp-int-secret" },
      model: { baseUrl: model.baseUrl, id: "test-model", apiKey: "k" },
      runtime: { dataDir, runTimeoutMs: 5000, schedulerIntervalMs: 60000 },
    }),
  );
  const token = service.auth.login("mcp-int-secret")!;
  const baseUrl = "http://localhost";
  const fetchApp = async (path: string, init?: RequestInit) =>
    service!.app.request(baseUrl + path, init);

  // 未鉴权访问拦截
  assert.equal((await fetchApp("/api/mcp/servers")).status, 401);

  const authHeaders = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const putRes = await fetchApp("/api/mcp/servers/demo_echo", {
    method: "PUT",
    headers: authHeaders,
    body: JSON.stringify({
      command: process.execPath,
      args: [echoScript],
      env: { API_TOKEN: "secret-should-not-leak" },
      description: "Integration echo MCP",
    }),
  });
  assert.equal(putRes.status, 200);
  const putBody = (await putRes.json()) as { server: { status: string; toolCount: number; envKeys: string[] } };
  assert.equal(putBody.server.status, "connected");
  assert.equal(putBody.server.toolCount, 1);
  assert.deepEqual(putBody.server.envKeys, ["API_TOKEN"]);
  assert.doesNotMatch(JSON.stringify(putBody), /secret-should-not-leak/);

  // 对话中模型直接调用 MCP 工具，不生成待审批，步骤时间线留下 MCP · demo_echo
  const client = createTestClient(
    () => "http://localhost",
    token,
    10_000,
    undefined,
  );
  // 复用 service.app.request 检查真实对话执行与 /api/runs
  const convRes = await fetchApp("/api/conversation?sessionId=main", { headers: { Authorization: `Bearer ${token}` } });
  const conv = (await convRes.json()) as { revision: string };
  const runId = "00000000-0000-4000-8000-000000000101";
  const runRes = await fetchApp("/api/conversation/run", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      sessionId: "main",
      runId,
      expectedRevision: conv.revision,
      message: { id: "00000000-0000-4000-8000-000000000102", content: "调用MCP回显" },
    }),
  });
  assert.equal(runRes.status, 200);
  const sseText = await runRes.text();
  assert.match(sseText, /RUN_FINISHED/);
  assert.match(sseText, /MCP_RESULT:mcp-echo-test/);

  const runsRes = await fetchApp("/api/runs?sessionId=main", { headers: { Authorization: `Bearer ${token}` } });
  const runsJson = (await runsRes.json()) as {
    runs: Array<{ runId: string; steps: Array<{ kind: string; title: string; detail: string | null; status: string }> }>;
  };
  const thisRun = runsJson.runs.find((r) => r.runId === runId);
  assert.ok(thisRun, "run should be recorded");
  assert.ok(
    thisRun.steps.some((step) => step.title === "MCP · demo_echo" && step.detail === "echo" && step.status === "succeeded"),
    `expected MCP step, got ${JSON.stringify(thisRun.steps)}`,
  );

  // 不应生成任何 pending approval
  const approvalsRes = await fetchApp("/api/approvals", { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(((await approvalsRes.json()) as { approvals: unknown[] }).approvals.length, 0);

  // 主聊天独立开关：关闭后全局仍 connected，但下一轮对话不再暴露该 MCP 工具；重新开启后恢复
  const assistantGet = await fetchApp("/api/assistant/mcp", { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(assistantGet.status, 200);
  const assistantInitial = (await assistantGet.json()) as { servers: Array<{ name: string; effectiveEnabled: boolean }> };
  assert.equal(assistantInitial.servers[0]?.effectiveEnabled, true);

  const muteRes = await fetchApp("/api/assistant/mcp", {
    method: "PUT",
    headers: authHeaders,
    body: JSON.stringify({ overrides: { demo_echo: false } }),
  });
  assert.equal(muteRes.status, 200);
  assert.equal(((await muteRes.json()) as { servers: Array<{ effectiveEnabled: boolean }> }).servers[0]?.effectiveEnabled, false);

  const secondServer = await fetchApp("/api/mcp/servers/extra", {
    method: "PUT",
    headers: authHeaders,
    body: JSON.stringify({ command: process.execPath, enabled: false }),
  });
  assert.equal(secondServer.status, 200);
  const setAssistant = (name: string, body: unknown, headers: HeadersInit = authHeaders) =>
    fetchApp(`/api/assistant/mcp/${name}`, { method: "PATCH", headers, body: JSON.stringify(body) });
  assert.equal((await setAssistant("demo_echo", { enabled: true }, {})).status, 401);
  assert.equal((await setAssistant("demo_echo", { enabled: "true" })).status, 400);
  const missing = await setAssistant("missing", { enabled: false });
  assert.equal(missing.status, 404);
  assert.equal((await missing.json() as { code: string }).code, "NOT_FOUND");
  const writes = await Promise.all([
    setAssistant("demo_echo", { enabled: true }),
    setAssistant("extra", { enabled: false }),
  ]);
  assert.deepEqual(writes.map((response) => response.status), [200, 200]);
  const merged = await fetchApp("/api/assistant/mcp", { headers: authHeaders });
  assert.deepEqual((await merged.json() as { overrides: Record<string, boolean> }).overrides, {
    demo_echo: true,
    extra: false,
  });
  assert.equal((await setAssistant("demo_echo", { enabled: false })).status, 200);
  assert.equal((await fetchApp("/api/mcp/servers/extra", { method: "DELETE", headers: authHeaders })).status, 200);

  // 全局连接仍然保持 connected
  const globalGet = await fetchApp("/api/mcp/servers/demo_echo", { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(((await globalGet.json()) as { server: { status: string } }).server.status, "connected");

  const conv2 = (await (await fetchApp("/api/conversation?sessionId=main", { headers: { Authorization: `Bearer ${token}` } })).json()) as { revision: string };
  const mutedRunRes = await fetchApp("/api/conversation/run", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      sessionId: "main",
      runId: "00000000-0000-4000-8000-000000000103",
      expectedRevision: conv2.revision,
      message: { id: "00000000-0000-4000-8000-000000000104", content: "调用MCP回显" },
    }),
  });
  const mutedSse = await mutedRunRes.text();
  assert.doesNotMatch(mutedSse, /MCP_RESULT:mcp-echo-test/);

  // PATCH 禁用 + DELETE 移除 + 确认 client 变量未使用警告消除
  assert.ok(client);
  const patchRes = await fetchApp("/api/mcp/servers/demo_echo", {
    method: "PATCH",
    headers: authHeaders,
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(patchRes.status, 200);
  assert.equal(((await patchRes.json()) as { server: { status: string } }).server.status, "disabled");

  const delRes = await fetchApp("/api/mcp/servers/demo_echo", {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(delRes.status, 200);
  const listRes = await fetchApp("/api/mcp/servers", { headers: { Authorization: `Bearer ${token}` } });
  assert.deepEqual(await listRes.json(), { servers: [], diagnostics: [] });
});
