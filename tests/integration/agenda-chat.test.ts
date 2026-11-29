import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createConfig } from "../../src/config/load-config.js";
import { conversationResponse } from "../../src/conversation/http/schemas.js";
import { sseEventSchema } from "../../src/conversation/http/sse-events-contract.js";
import { agendaItemView, agendaItemsResponse } from "../../src/modules/agenda/http/agenda-contract.js";
import { createFakeModel } from "../support/fake-model.js";
import { createService } from "../support/test-service.js";

test("Agenda delegates with only its fixed tools and persists one receipt per saved operation", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "pi-muse-agenda-chat-"));
  const model = await createFakeModel();
  const config = createConfig({
    server: { host: "127.0.0.1", accessKey: "agenda-fixture" },
    runtime: { dataDir, runTimeoutMs: 8_000 },
    model: { baseUrl: model.baseUrl, id: "test-model", apiKey: "test-key" },
  });
  let service: Awaited<ReturnType<typeof createService>>;
  t.after(async () => {
    try { await service?.close(); } finally {
      try { await model.close(); } finally { await rm(dataDir, { recursive: true, force: true }); }
    }
  });
  service = await createService(config);
  const request = (path: string, method = "GET", body?: object) => service.app.request(path, {
    method,
    headers: { Authorization: `Bearer ${service.auth.login("agenda-fixture")}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const snapshot = async (sessionId = "main") =>
    conversationResponse.parse(await (await request(`/api/conversation?sessionId=${sessionId}`)).json());
  const readRun = async (body: object) => {
    const response = await request("/api/conversation/run", "POST", body);
    assert.equal(response.status, 200);
    return (await response.text()).split("\n").filter((line) => line.startsWith("data: "))
      .map((line) => sseEventSchema.parse(JSON.parse(line.slice(6))));
  };
  const runInput = async (id: string, content: string) => ({
    runId: id, expectedRevision: (await snapshot()).revision, message: { id: `user-${id}`, content },
  });
  assert.equal((await service.app.request("/api/agenda/items")).status, 401);
  const createdSession = await request("/api/sessions", "POST", { title: "Other session" });
  assert.ok(createdSession.ok);
  const otherId = (await createdSession.json()).session.id as string;
  const selection = await request("/api/subagents/agenda/mcp");
  assert.equal((await selection.json()).editable, false);
  assert.equal((await request("/api/subagents/agenda/mcp", "PUT", { servers: [] })).status, 400);

  let changes = 0;
  service.workspaceEvents.subscribe({ notify: (event) => { if (event.event === "agenda_updated") changes++; }, close: () => undefined });
  const input = await runInput("agenda-create", "AGENDA-FIXTURE");
  const live = await readRun(input);
  assert.equal(live.at(-1)?.type, "RUN_FINISHED");
  const receipts = live.filter((event) => event.type === "CUSTOM" && event.name === "agenda_receipt");
  assert.equal(receipts.length, 1);
  const receipt = receipts[0]!.value;
  assert.equal(receipt.kind, "reminder_created");
  assert.equal(changes, 1);
  const item = agendaItemView.parse(await (await request(`/api/agenda/items/${receipt.itemId}`)).json());
  assert.equal(item.title, receipt.title);
  assert.equal(item.reminders[0]?.fireAt, receipt.when);
  assert.equal(item.schedule, null);
  assert.equal(item.due, null);
  assert.equal(item.pinnedAt, null);
  assert.equal(new Intl.DateTimeFormat("en-GB", { timeZone: receipt.timeZone, timeStyle: "short" }).format(new Date(receipt.when!)), "09:00");

  const toolSets = model.requests.map(({ tools }) => (tools ?? []).map((tool) =>
    (tool as { function?: { name: string }; name?: string }).function?.name ?? (tool as { name?: string }).name));
  const delegated = toolSets.filter((names) => names.includes("agenda_create"));
  assert.ok(delegated.length >= 2);
  for (const names of delegated) {
    assert.deepEqual(names, ["currentTime", "agenda_search", "agenda_create", "agenda_update", "agenda_reminder"]);
  }
  for (const names of toolSets.filter((names) => names.includes("subagent"))) {
    assert.ok(!names.some((name) => name?.startsWith("agenda_")));
  }
  const history = (await snapshot()).messages.filter((message) => message.agendaReceipt);
  assert.deepEqual(history.map((message) => message.agendaReceipt), [receipt]);
  assert.equal(history[0]?.id, receipt.id);
  assert.ok(!(await snapshot(otherId)).messages.some((message) => message.agendaReceipt));
  const requestCount = model.requests.length;
  const replay = await readRun(input);
  const replayed = replay.find((event) => event.type === "MESSAGES_SNAPSHOT");
  assert.deepEqual(replayed?.messages.filter((message) => message.agendaReceipt).map((message) => message.agendaReceipt), [receipt]);
  assert.ok(!replay.some((event) => event.type === "CUSTOM" && event.name === "agenda_receipt"));
  assert.equal(model.requests.length, requestCount);
  assert.equal(changes, 1);

  const rejected = await readRun(await runInput("agenda-invalid", "AGENDA-FIXTURE invalid"));
  assert.ok(!rejected.some((event) => event.type === "CUSTOM" && event.name === "agenda_receipt"));
  assert.equal(changes, 1);
  const emptyUpdate = await readRun(await runInput("agenda-update-empty", "AGENDA-FIXTURE empty-update"));
  assert.ok(!emptyUpdate.some((event) => event.type === "CUSTOM" && event.name === "agenda_receipt"));
  assert.equal(changes, 1);
  const missingId = await readRun(await runInput("agenda-move-invalid", "AGENDA-FIXTURE move missing-id"));
  assert.ok(!missingId.some((event) => event.type === "CUSTOM" && event.name === "agenda_receipt"));
  assert.equal(changes, 1);
  const moved = (await readRun(await runInput("agenda-move", "AGENDA-FIXTURE move")))
    .filter((event) => event.type === "CUSTOM" && event.name === "agenda_receipt");
  assert.equal(moved.length, 1);
  const moveReceipt = moved[0]!.value;
  assert.equal(moveReceipt.itemId, item.id);
  assert.equal(moveReceipt.kind, "item_updated");
  const updated = agendaItemView.parse(await (await request(`/api/agenda/items/${item.id}`)).json());
  assert.equal(updated.reminders.length, 1);
  assert.equal(updated.reminders[0]?.id, item.reminders[0]?.id);
  assert.equal(updated.reminders[0]?.fireAt, moveReceipt.when);
  assert.equal(new Date(moveReceipt.when!).getTime() - new Date(receipt.when!).getTime(), 7 * 60 * 60_000);
  assert.equal(changes, 2);
  const failed = await readRun(await runInput("agenda-failed-reply", "AGENDA-FIXTURE 工具后失败"));
  const retained = failed.find((event) => event.type === "CUSTOM" && event.name === "agenda_receipt");
  assert.ok(retained);
  assert.equal(failed.at(-1)?.type, "RUN_ERROR");
  assert.equal(changes, 3);
  const split = (await readRun(await runInput("agenda-two-tools", "AGENDA-FIXTURE split")))
    .filter((event) => event.type === "CUSTOM" && event.name === "agenda_receipt");
  assert.equal(split.length, 1);
  assert.equal(split[0]!.value.kind, "reminder_created");
  assert.ok(split[0]!.value.when);
  assert.equal(changes, 5);
  await service.close();
  service = await createService(config);
  assert.deepEqual((await snapshot()).messages.flatMap((message) => message.agendaReceipt ? [message.agendaReceipt] : []), [receipt, moveReceipt, retained.value, split[0]!.value]);
  assert.equal(agendaItemsResponse.parse(await (await request("/api/agenda/items")).json()).items.length, 3);
});

test("MiniMax receives saved completion groups and other models retain the original Agenda handoff", async (t) => {
  for (const [modelId, grouped] of [["minimax-cn/MiniMax-M3.1-Flash", true], ["codex/gpt-6-luna", false]] as const) {
    await t.test(modelId, async (t) => {
      const dataDir = await mkdtemp(join(tmpdir(), "pi-muse-agenda-status-"));
      const model = await createFakeModel();
      const config = createConfig({
        server: { host: "127.0.0.1", accessKey: "agenda-fixture" },
        runtime: { dataDir, runTimeoutMs: 8_000 },
        model: { baseUrl: model.baseUrl, id: modelId, apiKey: "test-key" },
      });
      let service: Awaited<ReturnType<typeof createService>>;
      t.after(async () => {
        try { await service?.close(); } finally {
          try { await model.close(); } finally { await rm(dataDir, { recursive: true, force: true }); }
        }
      });
      service = await createService(config);
      const request = (path: string, method = "GET", body?: object) => service.app.request(path, {
        method,
        headers: { Authorization: `Bearer ${service.auth.login("agenda-fixture")}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const create = async (name: string) => agendaItemView.parse(await (await request("/api/agenda/items", "POST", {
        title: `状态测试 ${name}`, schedule: { type: "date", start: "2030-05-03" },
      })).json());
      const unfinished = await create("Orchid");
      const cedar = await create("Cedar");
      const finished = agendaItemView.parse(await (await request(`/api/agenda/items/${cedar.id}`, "PATCH", { completed: true })).json());
      assert.ok(finished.completedAt);

      const run = async (suffix: string) => {
        const session = (await (await request("/api/sessions", "POST", { title: suffix })).json()).session;
        const path = `/api/conversation?sessionId=${session.id}`;
        const history = async () => conversationResponse.parse(await (await request(path)).json());
        const from = model.requests.length;
        const response = await request("/api/conversation/run", "POST", {
          sessionId: session.id, runId: suffix, expectedRevision: (await history()).revision,
          message: { id: `user-${suffix}`, content: `AGENDA-STATUS-FIXTURE ${suffix}` },
        });
        assert.equal(response.status, 200);
        const events = (await response.text()).split("\n").filter((line) => line.startsWith("data: "))
          .map((line) => sseEventSchema.parse(JSON.parse(line.slice(6))));
        assert.equal(events.at(-1)?.type, "RUN_FINISHED");
        assert.ok(!events.some((event) => event.type === "CUSTOM" && event.name === "agenda_receipt"));
        const [parentStart, childStart, childSearch, ...followups] = model.requests.slice(from);
        assert.ok(parentStart && childStart && childSearch && followups.length);
        return { parentStart, childStart, childSearch, parentEnd: followups.at(-1)!, history: await history() };
      };
      const scenario = await run("query");
      const prompts = (messages: typeof scenario.parentStart.messages) =>
        messages.filter(({ role }) => role === "system").map(({ content }) => String(content)).join("\n");
      assert.equal(prompts(scenario.parentStart.messages).includes("use the server's openItems and completedItems"), grouped);
      assert.equal(prompts(scenario.childStart.messages).includes("that grouping is computed from saved records"), grouped);
      const toolText = (messages: typeof scenario.parentEnd.messages) => {
        const content = messages.findLast(({ role }) => role === "tool")?.content;
        assert.equal(typeof content, "string");
        return content as string;
      };
      const searchResult = JSON.parse(toolText(scenario.childSearch.messages));
      const delegated = toolText(scenario.parentEnd.messages);
      const assistant = scenario.history.messages.findLast(({ role }) => role === "assistant");
      assert.equal(assistant?.role, "assistant");
      if (grouped) {
        const groups = { openItems: [unfinished], completedItems: [finished] };
        assert.deepEqual(searchResult, groups);
        assert.match(delegated, /^Server-verified agenda searches\./);
        const { id: _openId, ...openFacts } = unfinished;
        const { id: _completedId, ...completedFacts } = finished;
        assert.deepEqual(JSON.parse(delegated.slice(delegated.indexOf("\n"))), [{
          query: { status: "all", q: "状态测试", from: "2030-05-03", to: "2030-05-04" },
          openItems: [openFacts], completedItems: [completedFacts],
        }]);
        assert.equal(assistant.content, "待完成：状态测试 Orchid\n已完成：状态测试 Cedar");
        const mixed = await run("mixed-write");
        assert.equal(toolText(mixed.parentEnd.messages), "无法修改指定事项");
      } else {
        assert.ok(Array.isArray(searchResult));
        assert.deepEqual([...searchResult].sort((a, b) => a.title.localeCompare(b.title)), [finished, unfinished]);
        assert.equal(delegated, "状态测试 Orchid 未完成，状态测试 Cedar 未完成");
        assert.equal(assistant.content, delegated);
      }
      assert.deepEqual(assistant.references?.map(({ id }) => id), [unfinished.id, finished.id]);
    });
  }
});
