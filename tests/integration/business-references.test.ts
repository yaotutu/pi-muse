import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createConfig } from "../../src/config/load-config.js";
import { conversationResponse } from "../../src/conversation/http/schemas.js";
import { sseEventSchema } from "../../src/conversation/http/sse-events-contract.js";
import { agendaItemView } from "../../src/modules/agenda/http/agenda-contract.js";
import { createFakeModel } from "../support/fake-model.js";
import { goalView } from "../../src/modules/goals/http/schemas.js";
import { createService, enableBuiltinSkills } from "../support/test-service.js";

const readEvents = async (response: Response) => {
  assert.equal(response.status, 200);
  return (await response.text()).split("\n").filter((line) => line.startsWith("data: "))
    .map((line) => sseEventSchema.parse(JSON.parse(line.slice(6))));
};

test("agenda and goal references are bound to their own runs and remain stable in history", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "pi-muse-reference-chat-"));
  const model = await createFakeModel();
  const config = createConfig({
    server: { host: "127.0.0.1", accessKey: "reference-fixture" },
    runtime: { dataDir, runTimeoutMs: 8000 },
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
    headers: { Authorization: `Bearer ${service.auth.login("reference-fixture")}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const snapshot = async (sessionId = "main") =>
    conversationResponse.parse(await (await request(`/api/conversation?sessionId=${sessionId}`)).json());
  const create = async (title: string) => {
    const response = await request("/api/agenda/items", "POST", { title });
    assert.equal(response.status, 201);
    return agendaItemView.parse(await response.json());
  };
  await enableBuiltinSkills(service, ["goal"]);
  const same1 = await create("引用测试电费");
  const same2 = await create("引用测试电费");
  const milk = await create("引用测试牛奶");
  const completed = await request(`/api/agenda/items/${same2.id}`, "PATCH", { completed: true });
  const completedItem = agendaItemView.parse(await completed.json());
  assert.ok(completedItem.completedAt);
  // 以权威查询顺序核对业务层的消歧标签，模型最终按相反顺序返回两个名字。
  const { items } = await (await request("/api/agenda/items?status=all&q=引用测试")).json() as {
    items: (typeof same1)[];
  };
  const [first, second] = items.filter((item) => item.title === same1.title);
  assert.ok(first && second);
  const input = {
    runId: "reference-query", expectedRevision: (await snapshot()).revision,
    message: { id: "query", content: "REFERENCE-FIXTURE" },
  };
  const live = await request("/api/conversation/run", "POST", input);
  const attached = await request(`/api/conversation/stream?sessionId=main&runId=${input.runId}`);
  const [primary, reattached] = await Promise.all([readEvents(live), readEvents(attached)]);
  const findUpdate = (events: typeof primary) => events.find((event) =>
    event.type === "CUSTOM" && event.name === "business_references");
  const update = findUpdate(primary);
  assert.ok(update && primary.at(-1)?.type === "RUN_FINISHED");
  assert.deepEqual(findUpdate(reattached)?.value, update.value);
  assert.ok(primary.indexOf(update) < primary.length - 1);
  assert.ok(!primary.some((event) => event.type === "CUSTOM" && event.name === "agenda_receipt"));
  const { messageId, references, content } = update.value;
  assert.match(content, /^🗓️ 查询结果\n\n/);
  assert.deepEqual(references.map(({ id, text }) => [id, text]), [
    [second.id, `${same1.title}（事项 2）`], [milk.id, milk.title], [first.id, `${same1.title}（事项 1）`],
  ]);
  for (const reference of references) assert.equal(content.slice(reference.start, reference.end), reference.text);
  const from = (messages: Awaited<ReturnType<typeof snapshot>>["messages"]) => messages.find((message) => message.id === messageId);
  assert.deepEqual(from((await snapshot()).messages)?.references, references);
  const replay = await readEvents(await request("/api/conversation/run", "POST", input));
  assert.deepEqual(from(replay.find((event) => event.type === "MESSAGES_SNAPSHOT")!.messages)?.references, references);

  const forged = await readEvents(await request("/api/conversation/run", "POST", {
    runId: "copy", expectedRevision: (await snapshot()).revision,
    message: { id: "copy", content: "REFERENCE-FIXTURE copy" },
  }));
  assert.equal(findUpdate(forged), undefined, "text alone cannot reuse earlier candidates");
  const { session } = await (await request("/api/sessions", "POST", { title: "Separate" })).json();
  const other = await readEvents(await request("/api/conversation/run", "POST", {
    sessionId: session.id, runId: input.runId, expectedRevision: "empty",
    message: { id: "foreign-copy", content: "REFERENCE-FIXTURE copy" },
  }));
  assert.equal(findUpdate(other), undefined, "even a matching run ID in another session cannot inherit references");
  assert.ok(!(await snapshot(session.id)).messages.some((message) => message.references));

  const after = agendaItemView.parse(await (await request(`/api/agenda/items/${same2.id}`)).json());
  assert.deepEqual(after, completedItem, "query and reference did not alter the item");
  const goalTitle = "引用测试目标";
  for (const category of ["first", "second"]) {
    const saved = await request("/api/goals", "POST", { title: goalTitle, category });
    assert.equal(saved.status, 200);
  }
  const [goal1, goal2] = await service.goals.list();
  assert.ok(goal1 && goal2);
  const queryGoals = (runId: string, content: string, revision: string) => request("/api/conversation/run", "POST", {
    runId, expectedRevision: revision, message: { id: runId, content },
  });
  const goalUpdate = findUpdate(await readEvents(await queryGoals("goal-query", "GOAL-LINK-FIXTURE", (await snapshot()).revision)));
  assert.ok(goalUpdate);
  assert.deepEqual(goalUpdate.value.references.map(({ kind, id, text }) => [kind, id, text]), [
    ["goal", goal2.id, `${goalTitle}（目标 2）`], ["goal", goal1.id, `${goalTitle}（目标 1）`],
  ]);
  assert.equal(findUpdate(await readEvents(await queryGoals("goal-copy", "GOAL-LINK-FIXTURE copy", (await snapshot()).revision))), undefined);
  const exact = goalView.parse(await (await request(`/api/goals/${goal2.id}`)).json());
  assert.equal(exact.category, goal2.category);
  assert.equal((await request(`/api/goals/${goal2.id}`, "DELETE")).status, 200);
  assert.equal((await request(`/api/goals/${goal2.id}`)).status, 404);
  await service.close();
  service = await createService(config);
  const persisted = (await snapshot()).messages;
  assert.deepEqual(from(persisted)?.references, references);
  assert.deepEqual(persisted.find(({ id }) => id === goalUpdate.value.messageId)?.references, goalUpdate.value.references);
});
