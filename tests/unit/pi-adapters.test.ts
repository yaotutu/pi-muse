import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Type } from "typebox";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { createDataLayout, ensureLayout, initializeWorkspaceDocuments } from "../../src/storage/data-layout.js";
import { createMemoryRepository } from "../../src/modules/memory/storage/memory-repository.js";
import { createIdentityRepository } from "../../src/modules/identity/storage/identity-repository.js";
import { renderMemoryMarkdown } from "../../src/modules/memory/storage/memory-markdown.js";
import { createJobRepository } from "../../src/modules/jobs/storage/job-repository.js";
import { jobsModule } from "../../src/modules/jobs/storage/jobs-schema.js";
import { ensureSqliteModules } from "../../src/storage/sqlite-modules.js";
import { openSqliteDatabase } from "../../src/storage/sqlite-database.js";
import { createMemoryService } from "../../src/modules/memory/domain/memory-service.js";
import { createIdentityService } from "../../src/modules/identity/domain/identity-service.js";
import { createJobService } from "../../src/modules/jobs/domain/job-service.js";
import type { WebService } from "../../src/modules/web/domain/types.js";
import type { WeatherService } from "../../src/modules/weather/domain/types.js";
import { buildSystemPrompt } from "../../src/agent/prompts/system-prompt.js";
import { createResourceLoader } from "../../src/agent/runtime/resource-loader.js";
import { createTools } from "../../src/agent/tools/index.js";
import { guardPath, guardTool } from "../../src/workspace/agent/path-guard.js";

const setup = async (t: TestContext) => {
  const dir = await mkdtemp(join(tmpdir(), "personal-bot-pi-adapters-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const layout = createDataLayout(dir);
  const repository = createMemoryRepository(join(layout.profileDir, "memory.md"));
  const identityRepository = createIdentityRepository(join(layout.profileDir, "identity.json"));
  const identity = createIdentityService(identityRepository);
  const memory = createMemoryService(repository, identity);
  // 定时任务事实在 main.sqlite；工具装配只依赖端口，不碰存储细节。
  const jobsDatabase = await openSqliteDatabase(layout.mainDatabaseFile);
  t.after(() => jobsDatabase.close());
  await jobsDatabase.serialize(() => ensureSqliteModules(jobsDatabase, [jobsModule]));
  const jobs = createJobService(createJobRepository(jobsDatabase));
  const web: WebService = {
    search: async (query, count) =>
      query ? { results: [{ title: query, url: "https://example.test", snippet: String(count ?? 5) }], warnings: [], truncated: false } : { error: "empty query" },
    fetch: async (url, mode, maxChars) =>
      ({ url, finalUrl: url, status: 200, extractor: mode ?? "markdown", truncated: false, length: maxChars ?? 8, untrusted: true, text: "web body" }),
  };
  const weather: WeatherService = {
    getWeather: async (city) => ({
      text: city ? `weather:${city}` : "weather:default",
      isError: false,
    }),
  };
  await ensureLayout(layout);
  const tools = createTools({ root: layout.workspaceDir, memory, jobs, web, weather });
  // SDK ToolDefinition 的 context 与本测试无关；工具不访问 session 环境。
  const execute = (name: string, params: unknown) => tools.find((tool) => tool.name === name)!
    .execute("test-call", params as never, undefined, undefined, {} as never);
  return { layout, memory, identity, jobs, tools, execute };
};

test("tool registration defines one explicit ordered allowlist and unchanged schemas", async (t) => {
  const { tools, layout, memory, jobs } = await setup(t);
  assert.deepEqual(tools.map((tool) => tool.name), [
    "currentTime", "memory", "memory_search", "schedule", "read", "grep", "find", "ls",
    "write", "edit", "search_web", "web_fetch", "get_weather",
  ]);
  assert.equal(new Set(tools.map((tool) => tool.name)).size, 13);
  assert.ok(tools.every((tool) => tool.name !== "bash"));
  const readOnly = createTools({ root: layout.workspaceDir, memory, jobs, writableEnabled: false });
  assert.ok(readOnly.every((tool) => !["bash", "edit", "write"].includes(tool.name)));
  assert.partialDeepStrictEqual(tools[0].parameters, { additionalProperties: false, properties: {} });
  assert.deepEqual(Reflect.get(tools[1].parameters, "required"), ["action"]);
  assert.deepEqual(Reflect.get(tools[2].parameters, "required"), ["query"]);
  assert.deepEqual(Reflect.get(tools[3].parameters, "required"), ["action", "prompt", "at"]);
});

test("path guard accepts workspace paths but rejects traversal and prefix siblings", () => {
  const root = resolve("/tmp/personal-bot-workspace");
  for (const raw of [undefined, null, "", "  ", ".", 123]) {
    assert.equal(guardPath(root, raw), root);
  }
  assert.equal(guardPath(root, "docs/file.txt"), join(root, "docs/file.txt"));
  for (const raw of ["docs/../file.txt", join(root, "file.txt"), "../secret", "/etc/passwd", root + "-other/file.txt", "docs/../../secret"]) {
    assert.equal(guardPath(root, raw), null);
  }
});

test("guarded tools deny before execution and forward the resolved path with all execution arguments", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "pi-guard-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const calls: unknown[][] = [];
  const definition: ToolDefinition<any, any> = {
    name: "read", label: "Read", description: "test", parameters: Type.Object({}),
    execute: async (...args) => {
      calls.push(args);
      return { content: [{ type: "text", text: "ok" }], details: undefined };
    },
  };
  const guarded = guardTool(definition, root);
  const signal = new AbortController().signal;
  const update = () => {};
  const context = {} as never;
  const denied = await guarded.execute("denied", { path: "../secret" }, signal, update, context);
  assert.deepEqual(denied, {
    content: [{ type: "text", text: "Access denied: path is outside the documents directory or contains a symlink." }],
    details: { denied: true }, isError: true,
  });
  assert.equal(calls.length, 0);
  const params = { path: "docs/file.txt" };
  assert.deepEqual(await guarded.execute("allowed", params, signal, update, context), {
    content: [{ type: "text", text: "ok" }], details: undefined,
  });
  assert.deepEqual(calls, [["allowed", { path: join(root, "docs/file.txt") }, signal, update, context]]);
});

test("currentTime tool keeps readable output and structured time metadata", async (t) => {
  const { execute } = await setup(t);
  const result = await execute("currentTime", {});
  const details = result.details as { iso: string; timeZone: string; locale: string };
  assert.ok(Number.isFinite(Date.parse(details.iso)));
  assert.ok(details.timeZone);
  assert.ok(details.locale);
  assert.match((result.content[0] as { text: string }).text, /ISO 8601:/);
});

test("memory tools remember, search, edit and forget strictly by id and share service data", async (t) => {
  const { execute, memory } = await setup(t);
  const text = (result: { content: unknown[] }) => (result.content[0] as { text: string }).text;
  assert.equal((await execute("memory", { action: "remember", text: " " })).isError, true);
  assert.equal((await execute("memory", { action: "forget" })).isError, true, "forget without id is rejected");
  assert.equal((await execute("memory", { action: "forget", keyword: "tea" })).isError, true, "keyword is no longer a selector");
  await execute("memory", { action: "remember", text: "likes tea" });
  await memory.add("tea with milk", "Apps UI");
  await memory.add("likes coffee", "Apps UI");
  const found = text(await execute("memory_search", { query: "tea" }));
  assert.equal(found.split("\n").length, 2);
  assert.match(found, /^- \[[0-9a-f-]{36}\] /);
  assert.equal(text(await execute("memory_search", { query: "none" })), 'No memory matches "none".');
  const [first, second] = await memory.list();
  assert.match(text(await execute("memory", { action: "edit", id: first.id, text: "likes green tea" })), /^Edited memory /);
  assert.equal((await execute("memory", { action: "edit", id: first.id, text: " " })).isError, true);
  assert.equal(text(await execute("memory", { action: "edit", id: "missing", text: "x" })), "No memory with id missing.");
  // 按 id 精确删除：同样含 tea 的另一条保持不变，不会批量误删。
  assert.equal(text(await execute("memory", { action: "forget", id: first.id })), `Forgot memory ${first.id}`);
  assert.deepEqual((await memory.list()).map((entry) => entry.text), [second.text, "likes coffee"]);
  assert.equal(text(await execute("memory", { action: "forget", id: first.id })), `No memory with id ${first.id}.`);
});

test("memory tool reports the memory limit as a controlled denial instead of dropping old items", async (t) => {
  const { execute, memory, layout } = await setup(t);
  await writeFile(join(layout.profileDir, "memory.md"), renderMemoryMarkdown(Array.from({ length: 500 }, (_, i) => ({
    id: `m${i}`, text: `fact ${i}`, source: "test",
    createdAt: "2026-10-10T00:00:00.000Z", updatedAt: "2026-10-10T00:00:00.000Z",
  }))));
  const result = await execute("memory", { action: "remember", text: "one too many" });
  assert.equal(result.isError, true);
  assert.deepEqual(result.details, { denied: true });
  assert.match((result.content[0] as { text: string }).text, /Memory limit reached \(500\)/);
  assert.equal((await memory.list()).length, 500);
  assert.equal((await memory.list())[0].id, "m0");
});

test("schedule tool preserves input denials and creates/cancels through the job service", async (t) => {
  const { execute, jobs } = await setup(t);
  for (const params of [
    { action: "create", prompt: "", at: "2030-01-01" },
    { action: "create", prompt: "test", at: "bad date" },
    { action: "create", prompt: "test", at: "nope", daily: true },
    { action: "cancel", prompt: "-", at: "-" },
  ]) assert.equal((await execute("schedule", params)).isError, true);
  assert.deepEqual(await jobs.list(), []);
  await execute("schedule", { action: "create", prompt: "drink tea", at: "2030-01-01T09:00:00+08:00" });
  const [job] = await jobs.list();
  assert.equal(job.prompt, "drink tea");
  const listed = await execute("schedule", { action: "list", prompt: "-", at: "-" });
  assert.match((listed.content[0] as { text: string }).text, /drink tea/);
  await execute("schedule", { action: "cancel", prompt: "-", at: "-", jobId: job.id });
  assert.equal((await jobs.list())[0].enabled, false);
});


test("weather tool uses the weather service without exposing network details", async (t) => {
  const { execute } = await setup(t);
  const explicit = await execute("get_weather", { city: "上海" });
  assert.equal(explicit.isError, false);
  assert.equal((explicit.content[0] as { text: string }).text, "weather:上海");
  assert.deepEqual(explicit.details, { source: "open-meteo" });
});

test("system prompt business guidance follows the final tool allowlist", async (t) => {
  const { layout, memory } = await setup(t);
  const closed = await buildSystemPrompt({
    layout,
    memory,
    allowedToolNames: ["currentTime", "read", "grep", "find", "ls"],
  });
  for (const unavailable of [
    "Use database for the server-managed SQLite database",
    "write/edit directly create or modify",
    "instructions reads or replaces",
    "For maintaining Pi Muse product skills",
    "memory_search",
    "schedule",
    "monitor",
    "goal",
    "get_weather",
    "search_web",
    "web_fetch",
    "browser",
  ]) assert.doesNotMatch(closed, new RegExp(unavailable.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));

  const open = await buildSystemPrompt({
    layout,
    memory,
    allowedToolNames: [
      "database", "write", "edit", "instructions", "skills", "memory", "memory_search",
      "schedule", "monitor", "goal", "get_weather", "search_web", "web_fetch",
      "browser",
    ],
  });
  for (const available of [
    "Use database for the server-managed SQLite database",
    "without per-operation approval or table-level permissions",
    "write/edit directly create or modify",
    "instructions reads or replaces",
    "Skill assets are stored once",
    "memory_search to look",
    "Use schedule",
    "Use monitor",
    "global personal goals",
    "Use get_weather",
    "search_web and web_fetch",
    "unified `browser` tool",
  ]) assert.match(open, new RegExp(available.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));
});

test("web tools expose controlled search and fetch projections", async (t) => {
  const { execute } = await setup(t);
  const search = await execute("search_web", { query: "personal bot", count: 2 });
  assert.deepEqual(JSON.parse((search.content[0] as { text: string }).text), {
    results: [{ title: "personal bot", url: "https://example.test", snippet: "2" }], warnings: [], truncated: false,
  });
  const failed = await execute("search_web", { query: "" });
  assert.equal(failed.isError, true);
  const fetched = await execute("web_fetch", {
    url: "https://example.test",
    extractMode: "text",
    maxChars: 123,
  });
  assert.equal(fetched.isError, false);
  const value = JSON.parse((fetched.content[0] as { text: string }).text);
  assert.deepEqual(value, {
    url: "https://example.test",
    finalUrl: "https://example.test", status: 200, extractor: "text",
    truncated: false, length: 123, untrusted: true, text: "web body",
  });
});

test("system prompt describes searchable memory and schedules without expanding permissions", async (t) => {
  const { layout, memory, execute } = await setup(t);
  // 记忆是沉淀库：prompt 只告知数量与检索入口，条目正文不得进入每轮上下文。
  await execute("memory", { action: "remember", text: "likes tea" });
  const prompt = await buildSystemPrompt({
    layout,
    memory,
    allowedToolNames: [
      "write", "edit", "instructions", "skills", "memory", "memory_search", "schedule",
      "currentTime", "read", "grep", "find", "ls",
    ],
  });
  const text = prompt.replace(/\s+/g, " ");
  assert.match(text, /use memory_search to look them up by keyword/);
  assert.match(text, /edit\/forget take the id from memory_search/);
  assert.match(prompt, /## Long-term memory\n1 saved item\(s\) are stored but not loaded into this prompt/);
  assert.doesNotMatch(prompt, /likes tea/);
  assert.match(text, /Never store credentials, API keys, or secrets/);
  assert.match(text, /schedule to create, list, or cancel scheduled assistant jobs on explicit user requests/);
  assert.match(text, /These jobs run later in this conversation/);
  assert.match(text, /Job results appear in this conversation and may require a refresh or later sync/);
  assert.match(text, /delegate personal appointments, to-dos and one-off personal reminders to it/);
  assert.match(text, /single instance workspace as their root/);
  assert.match(text, /read\/grep\/find\/ls tools use the workspace root/);
  assert.match(text, /Absolute paths, parent traversal and symlinks cannot bypass/);
  assert.match(text, /workspace paths never install or modify product skills/);
  assert.doesNotMatch(text, /private workspace|explicit shared/);

  assert.match(text, /if the skills tool is unavailable, say so instead of writing to a wrong location/);
  assert.match(text, /enabling never happens implicitly through another tool/);
  assert.match(text, /Skill assets are stored once for the instance; the assistant configuration selects whether a skill is enabled/);
  assert.match(text, /Assistant instructions never grant additional tools, file access or approval/);
  assert.doesNotMatch(text, /you have no file write access/);
  assert.match(text, /currentTime reads the local clock/);
  assert.doesNotMatch(prompt, /information background/i);
  assert.match(text, /No shell or email tools are available/);
  assert.match(text, /Never claim to have performed an action you cannot do/);
});

test("system prompt reads profile files in order, omits blanks and refreshes memory/identity", async (t) => {
  const { layout, memory, identity } = await setup(t);
  const base = await buildSystemPrompt({ layout, memory, allowedToolNames: ["memory", "memory_search"] });
  // 人设不钉死在 base：名字来自 identity/SOUL 注入段。
  assert.ok(base.startsWith("You are the user's personal assistant"));
  assert.ok(!base.includes("## Your identity"));
  await writeFile(layout.soulFile, "  gentle assistant  \n");
  await writeFile(layout.userFile, "  tea lover\n");
  await memory.add("likes tea", "chat");
  await identity.save({ name: "Tea Bot" });
  const prompt = await buildSystemPrompt({ layout, memory, allowedToolNames: ["memory", "memory_search"] });
  assert.equal(prompt, base +
    "\n\n## Your identity (SOUL)\ngentle assistant" +
    "\n\n## The user (USER)\ntea lover" +
    "\n\n## Long-term memory\n1 saved item(s) are stored but not loaded into this prompt. Use memory_search to look them up when they may matter.\n" +
    "\n## Identity settings\n- Assistant name: Tea Bot\n- Tone: warm\n");
  await writeFile(layout.soulFile, "new soul");
  await writeFile(layout.userFile, "  \n");
  const refreshed = await buildSystemPrompt({ layout, memory, allowedToolNames: ["memory", "memory_search"] });
  assert.match(refreshed, /## Your identity \(SOUL\)\nnew soul/);
  assert.ok(!refreshed.includes("The user (USER)"));
  assert.ok(!refreshed.includes("gentle assistant"));
});

test("first-run BOOTSTRAP.md is seeded on fresh workspaces and retires once SOUL or USER is filled", async (t) => {
  const { layout, memory } = await setup(t);
  await initializeWorkspaceDocuments(layout);
  const firstRun = await buildSystemPrompt({ layout, memory, allowedToolNames: ["write", "edit"] });
  assert.match(firstRun, /## First-run onboarding \(BOOTSTRAP\)/);
  assert.match(firstRun, /assistant\/SOUL\.md/);

  // 写入 SOUL.md 后破冰引导自动退出，不再注入系统提示词。
  await writeFile(layout.soulFile, "Concise and pragmatic assistant");
  const afterSoul = await buildSystemPrompt({ layout, memory, allowedToolNames: ["write", "edit"] });
  assert.doesNotMatch(afterSoul, /First-run onboarding \(BOOTSTRAP\)/);
  assert.match(afterSoul, /## Your identity \(SOUL\)\nConcise and pragmatic assistant/);

  // 删除 BOOTSTRAP.md 后再次初始化不会在已有工作区重新生成。
  await writeFile(layout.soulFile, "");
  await rm(layout.bootstrapFile);
  await initializeWorkspaceDocuments(layout);
  const afterDelete = await buildSystemPrompt({ layout, memory, allowedToolNames: ["write", "edit"] });
  assert.doesNotMatch(afterDelete, /First-run onboarding \(BOOTSTRAP\)/);
});

test("resource loader isolates CLI resources and supplies only the explicit system prompt", async () => {
  const resources = createResourceLoader("custom prompt");
  assert.deepEqual(resources.getExtensions().extensions, []);
  assert.deepEqual(resources.getExtensions().errors, []);
  assert.deepEqual(resources.getSkills(), { skills: [], diagnostics: [] });
  assert.deepEqual(resources.getPrompts(), { prompts: [], diagnostics: [] });
  assert.deepEqual(resources.getThemes(), { themes: [], diagnostics: [] });
  assert.deepEqual(resources.getAgentsFiles(), { agentsFiles: [] });
  assert.equal(resources.getSystemPrompt(), "custom prompt");
  assert.equal(resources.getSystemPromptSource(), undefined);
  assert.deepEqual(resources.getAppendSystemPrompt(), []);
  assert.deepEqual(resources.getAppendSystemPromptSources(), []);
  await resources.reload();
  assert.equal(resources.getSystemPrompt(), "custom prompt");
});
