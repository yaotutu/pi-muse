import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { Buffer } from "node:buffer";
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createService } from "../support/test-service.js";
import { createConfig } from "../../src/config/load-config.js";
import { instructionsTool } from "../../src/agent/instructions/instructions.js";
import { createWritableFileTools } from "../../src/workspace/agent/files-writable.js";
import type { WorkspaceFileSelector } from "../../src/workspace/domain/files-service.js";
import {
  workspaceContentResponse,
  workspaceListResponse,
  workspaceTextWriteResponse,
} from "../../src/workspace/http/workspace-files-contract.js";

type Service = Awaited<ReturnType<typeof createService>>;

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC",
  "base64",
);

const openService = async (t: TestContext, options: { modelBaseUrl?: string; existingAgent?: boolean } = {}) => {
  let service: Service | undefined;
  const dataDir = await mkdtemp(join(tmpdir(), "pi-muse-workspace-files-"));
  t.after(async () => {
    try { await service?.close(); } finally { await rm(dataDir, { recursive: true, force: true }); }
  });
  if (options.existingAgent) await mkdir(join(dataDir, "sessions", "trip-2026"), { recursive: true, mode: 0o700 });
  service = await createService(createConfig({
    ...(options.modelBaseUrl ? {
      model: { baseUrl: options.modelBaseUrl, id: "test-model", apiKey: "test-key" },
    } : {}),
    runtime: { dataDir, runTimeoutMs: 15000, schedulerIntervalMs: 60000 },
  }));
  return {
    service: service!,
    dataDir,
    headers: { Authorization: `Bearer ${service.auth.login()}` },
  };
};

const request = (service: Service, path: string, init: RequestInit = {}) =>
  service.app.request(path, {
    ...init,
    headers: { ...init.headers, ...(init.body ? { "Content-Type": "application/json" } : {}) },
  });

const jsonBody = (body: unknown) => JSON.stringify(body);

const waitUntil = async <T>(check: () => Promise<T> | T, description: string) => {
  for (let index = 0; index < 300; index++) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Timed out waiting for ${description}`);
};

test("workspace files: all five operations require Bearer auth", async (t) => {
  const { service } = await openService(t);
  const cases = [
    ["/api/workspace/files?", "GET"],
    ["/api/workspace/files/content?path=note.md", "GET"],
    ["/api/workspace/files/text?path=note.md", "POST"],
    ["/api/workspace/files/text?path=note.md", "PUT"],
    ["/api/workspace/files?path=note.md", "DELETE"],
  ] as const;
  for (const [path, method] of cases) {
    const response = await request(service, path, { method, body: method === "GET" || method === "DELETE" ? undefined : jsonBody({ content: "x", confirmed: true }) });
    assert.equal(response.status, 401, `${method} ${path} must require auth`);
  }
});

test("workspace files: flat listing is stable and skips links, and old selectors are rejected", async (t) => {
  const {service,headers}=await openService(t);
  const root=service.layout.workspaceDir;
  await mkdir(join(root,"z-dir")); await writeFile(join(root,"a.md"),"flat text"); await symlink(join(root,"a.md"),join(root,"link.md"));
  const response=await request(service,"/api/workspace/files",{headers}); assert.equal(response.status,200);
  const body=workspaceListResponse.parse(await response.json());
  assert.deepEqual(Object.keys(body).sort(),["entries","path"]);
  assert.deepEqual(body.entries.map((e)=>e.path),["assistant","files","subagents","z-dir","a.md"]);
  assert.deepEqual((await (await request(service,"/api/workspace/files?path=z-dir",{headers})).json()).entries,[]);
  for(const query of ["scope=anything","sessionId=main","path=..","path=/etc","path=a%5Cb"]) assert.equal((await request(service,`/api/workspace/files?${query}`,{headers})).status,400,query);
});

test("workspace files: text create, update and read preserve exact UTF-8 content", async (t) => {
  const { service, dataDir, headers } = await openService(t);
  const content = "\uFEFF第一行\nsecond line\n";
  const root = join(dataDir, "workspace");
  await writeFile(join(root, "image.png"), PNG_1X1);
  await writeFile(join(root, "binary.bin"), Buffer.from([0, 1, 2, 3]));
  const create = await request(service, "/api/workspace/files/text", {
    method: "POST", headers, body: jsonBody({ path: "notes/read-me.md", content, confirmed: true }),
  });
  assert.equal(create.status, 200);
  const created = workspaceTextWriteResponse.parse(await create.json());
  assert.equal(created.kind, "text");
  assert.equal(created.content, content);
  assert.equal(created.size, Buffer.byteLength(content, "utf8"));
  assert.equal(created.path, "notes/read-me.md");
  assert.equal((await readFile(join(root, "notes", "read-me.md"))).equals(Buffer.from(content, "utf8")), true);

  const conflict = await request(service, "/api/workspace/files/text", {
    method: "POST", headers, body: jsonBody({ path: "notes/read-me.md", content: "again", confirmed: true }),
  });
  assert.equal(conflict.status, 409);

  const replacement = "\uFEFF短中文";
  const update = await request(service, "/api/workspace/files/text", {
    method: "PUT", headers, body: jsonBody({ path: "notes/read-me.md", content: replacement, confirmed: true }),
  });
  assert.equal(update.status, 200);
  const updated = workspaceTextWriteResponse.parse(await update.json());
  assert.equal(updated.content, replacement);
  assert.equal(updated.size, Buffer.byteLength(replacement, "utf8"));
  assert.equal((await readFile(join(root, "notes", "read-me.md"))).equals(Buffer.from(replacement, "utf8")), true);

  const read = await request(service, "/api/workspace/files/content?path=notes/read-me.md", { headers });
  assert.equal(read.status, 200);
  const detail = workspaceContentResponse.parse(await read.json());
  assert.equal(detail.kind, "text");
  assert.equal(detail.content, replacement);
  assert.equal(detail.size, Buffer.byteLength(replacement, "utf8"));

  for (const [path, original] of [["image.png", PNG_1X1], ["binary.bin", Buffer.from([0, 1, 2, 3])] as const] as const) {
    const refused = await request(service, "/api/workspace/files/text", {
      method: "PUT", headers,
      body: jsonBody({ path, content: "not an image", confirmed: true }),
    });
    assert.equal(refused.status, 400, path);
    assert.equal((await readFile(join(root, path))).equals(original), true, path);
  }

  for (const body of [
    { path: "new.md", content: "x", confirmed: false },
    { path: "bad name.md", content: "x", confirmed: true },
    { path: "../new.md", content: "x", confirmed: true },
    { path: "a/../new.md", content: "x", confirmed: true },
    { sessionId: "main", path: "new.md", content: "x", confirmed: true },
    { path: "new.md", content: "\0", confirmed: true },
  ]) {
    const response = await request(service, "/api/workspace/files/text", { method: "POST", headers, body: jsonBody(body) });
    assert.equal(response.status, 400, JSON.stringify(body));
  }

  const oversized = await request(service, "/api/workspace/files/text", {
    method: "POST", headers, body: jsonBody({ path: "large.md", content: "a".repeat(100001), confirmed: true }),
  });
  assert.equal(oversized.status, 413);
  const missingUpdate = await request(service, "/api/workspace/files/text", {
    method: "PUT", headers, body: jsonBody({ path: "missing.md", content: "x", confirmed: true }),
  });
  assert.equal(missingUpdate.status, 404);

  const boundaryRequest = {
    scope: "shared",
    sessionId: null,
    path: "response-boundary.md",
    content: "boundary",
    confirmed: true,
    debug: "must-not-leak",
  } as WorkspaceFileSelector & { content: string; confirmed: boolean; debug: string };
  const boundaryCreate = await service.workspaceFiles.create(boundaryRequest);
  const boundaryUpdate = await service.workspaceFiles.update(boundaryRequest);
  for (const result of [boundaryCreate, boundaryUpdate]) {
    assert.equal("confirmed" in result, false);
    assert.equal("debug" in result, false);
    assert.deepEqual(
      Object.keys(result).sort(),
      ["content", "kind", "mimeType", "name", "path", "size", "updatedAt"].sort(),
    );
  }
});

test("workspace files: downloads classify PNG, binary and SVG text with byte limits", async (t) => {
  const { service, dataDir, headers } = await openService(t);
  const root = join(dataDir, "workspace");
  await writeFile(join(root, "logo.png"), PNG_1X1);
  await writeFile(join(root, "fake.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]));
  await writeFile(join(root, "photo.jpg"), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1]));
  await writeFile(join(root, "animation.gif"), Buffer.from("GIF89a trailer"));
  await writeFile(join(root, "picture.webp"), Buffer.concat([
    Buffer.from("RIFF"), Buffer.from([4, 0, 0, 0]), Buffer.from("WEBP data"),
  ]));
  await writeFile(join(root, "blob.bin"), Buffer.from([0, 1, 2, 3]));
  await writeFile(join(root, "page.svg"), "<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>");

  const png = workspaceContentResponse.parse(await (await request(service, "/api/workspace/files/content?path=logo.png", { headers })).json());
  assert.equal(png.kind, "image");
  assert.equal(png.mimeType, "image/png");
  assert.equal(Buffer.from(png.dataBase64, "base64").equals(PNG_1X1), true);

  const fakePng = workspaceContentResponse.parse(await (await request(service, "/api/workspace/files/content?path=fake.png", { headers })).json());
  assert.equal(fakePng.kind, "binary");
  const jpeg = workspaceContentResponse.parse(await (await request(service, "/api/workspace/files/content?path=photo.jpg", { headers })).json());
  assert.equal(jpeg.kind, "image");
  assert.equal(jpeg.mimeType, "image/jpeg");
  const gif = workspaceContentResponse.parse(await (await request(service, "/api/workspace/files/content?path=animation.gif", { headers })).json());
  assert.equal(gif.kind, "image");
  assert.equal(gif.mimeType, "image/gif");
  const webp = workspaceContentResponse.parse(await (await request(service, "/api/workspace/files/content?path=picture.webp", { headers })).json());
  assert.equal(webp.kind, "image");
  assert.equal(webp.mimeType, "image/webp");

  const binary = workspaceContentResponse.parse(await (await request(service, "/api/workspace/files/content?path=blob.bin", { headers })).json());
  assert.equal(binary.kind, "binary");
  assert.equal(binary.mimeType, "application/octet-stream");

  const svg = workspaceContentResponse.parse(await (await request(service, "/api/workspace/files/content?path=page.svg", { headers })).json());
  assert.equal(svg.kind, "text");
  assert.match(svg.content, /<svg/);

  await writeFile(join(root, "large.bin"), Buffer.alloc(8 * 1024 * 1024 + 1, 1));
  const tooLarge = await request(service, "/api/workspace/files/content?path=large.bin", { headers });
  assert.equal(tooLarge.status, 413);
});

test("workspace files: FIFOs are rejected without blocking or leaking paths", async (t) => {
  if (process.platform === "win32") return;
  const { service, dataDir, headers } = await openService(t);
  const fifo = join(dataDir, "workspace", "pipe.fifo");
  execFileSync("mkfifo", [fifo]);
  const response = await request(service, "/api/workspace/files/content?path=pipe.fifo", { headers });
  assert.equal(response.status, 400);
  const body = await response.json() as { error: string };
  assert.equal(typeof body.error, "string");
  assert.equal(body.error.includes(dataDir), false);
});

test("workspace files: directory entry limit is honest and deletes only regular files", async (t) => {
  const { service, dataDir, headers } = await openService(t);
  const root = join(dataDir, "workspace");
  await mkdir(join(root, "directory"), { recursive: true });
  await writeFile(join(root, "delete-me.md"), "bye");
  await symlink(join(root, "delete-me.md"), join(root, "link.md"));
  for (let index = 0; index < 1001; index++) await mkdir(join(root, `entry-${String(index).padStart(4, "0")}`));

  const tooMany = await request(service, "/api/workspace/files", { headers });
  assert.equal(tooMany.status, 413);

  for (const path of ["directory", "link.md", "missing.md"]) {
    const response = await request(service, `/api/workspace/files?path=${encodeURIComponent(path)}`, { method: "DELETE", headers });
    assert.equal(response.status, path === "missing.md" ? 404 : 400, path);
  }
  const deleted = await request(service, "/api/workspace/files?path=delete-me.md", { method: "DELETE", headers });
  assert.equal(deleted.status, 200);
  assert.deepEqual(await deleted.json(), { path: "delete-me.md", ok: true });
  assert.equal(await stat(join(root, "delete-me.md")).catch(() => null), null);
});

test("workspace files: target and parent symlinks cannot read, write or delete through links", async (t) => {
  const { service, dataDir, headers } = await openService(t);
  const root = join(dataDir, "workspace");
  const outside = join(dataDir, "outside");
  await mkdir(outside, { recursive: true });
  await writeFile(join(outside, "secret.md"), "SECRET");
  await symlink(join(outside, "secret.md"), join(root, "target-link.md"));
  await symlink(outside, join(root, "parent-link"));

  for (const path of ["target-link.md", "parent-link/secret.md"]) {
    const read = await request(service, `/api/workspace/files/content?path=${encodeURIComponent(path)}`, { headers });
    assert.equal(read.status, 400, path);
    const create = await request(service, "/api/workspace/files/text", {
      method: "POST", headers,
      body: jsonBody({ path: path === "target-link.md" ? "target-link.md" : "parent-link/new.md", content: "x", confirmed: true }),
    });
    assert.equal(create.status, 400, path);
    const remove = await request(service, `/api/workspace/files?path=${encodeURIComponent(path)}`, { method: "DELETE", headers });
    assert.equal(remove.status, 400, path);
  }
  assert.equal(await readFile(join(outside, "secret.md"), "utf8"), "SECRET");
  assert.equal(await stat(join(outside, "new.md")).catch(() => null), null);
});

test("workspace files: model direct write and manual save share workspace without approval", async (t) => {
  const opened = await openService(t);
  const { service, headers } = opened;
  const root = service.layout.workspaceDir;
  const writeTool = createWritableFileTools(
    root,
    { sessionId: "main", runId: "direct-write" },
    service.layout.workspaceDir,
    service.workspaceCommits,
  ).find((tool) => tool.name === "write")!;
  const toolResult = await (writeTool.execute as unknown as (
    id: string,
    params: { path: string; content: string },
  ) => Promise<{ isError?: boolean; content: Array<{ text?: string }> }>)(
    "model-write-call",
    { path: "draft.md", content: "MODEL-DIRECT-CONTENT" },
  );
  assert.equal(toolResult.isError, undefined);
  assert.deepEqual(await service.actions.snapshotPending(), []);
  assert.equal(await readFile(join(opened.dataDir, "workspace", "draft.md"), "utf8"), "MODEL-DIRECT-CONTENT");

  const manual = await request(service, "/api/workspace/files/text", {
    method: "PUT", headers,
    body: jsonBody({ path: "draft.md", content: "MANUAL-SAFE-CONTENT", confirmed: true }),
  });
  assert.equal(manual.status, 200);
  assert.equal(await readFile(join(opened.dataDir, "workspace", "draft.md"), "utf8"), "MANUAL-SAFE-CONTENT");
});

test("workspace managed Markdown and settings endpoints read and replace the same exact text", async (t) => {
  const { service, headers } = await openService(t);
  const entries = [
    { path: "assistant/USER.md", settings: "/api/profile", key: "user" },
    { path: "assistant/SOUL.md", settings: "/api/profile", key: "soul" },
    { path: "assistant/AGENTS.md", settings: "/api/assistant/instructions", key: "instructions" },
    { path: "subagents/sms/AGENTS.md", settings: "/api/information/preferences", key: "instructions" },
  ];
  for (const { path, settings, key } of entries) {
    const file = `/api/workspace/files/content?path=${path}`;
    const initial = await request(service, file, { headers });
    assert.equal(initial.status, 200, path);
    assert.equal((await initial.json()).content, "");
    const fromSettings = "  设置正文\n";
    const settingUpdate = await request(service, settings, {
      headers, method: "PUT", body: jsonBody({ [key]: fromSettings }),
    });
    assert.equal(settingUpdate.status, 200, settings);
    assert.equal((await (await request(service, file, { headers })).json()).content, fromSettings);
    const fromWorkspace = "  文件正文\n\n";
    const putWorkspace = (content: string) => request(service, "/api/workspace/files/text", {
      headers, method: "PUT", body: jsonBody({ path, content, confirmed: true }),
    });
    assert.equal((await putWorkspace(fromWorkspace)).status, 200, path);
    assert.equal((await (await request(service, settings, { headers })).json())[key], fromWorkspace);
    assert.equal((await putWorkspace("a".repeat(20_001))).status, 413);
    assert.equal((await request(service, `/api/workspace/files?path=${path}`, {
      headers, method: "DELETE",
    })).status, 400);
    assert.equal((await request(service, settings, {
      headers, method: "PUT", body: jsonBody({ [key]: "invalid\0text" }),
    })).status, 400);
    assert.equal((await putWorkspace("")).status, 200);
    assert.equal((await (await request(service, settings, { headers })).json())[key], "");
  }
});

test("profile PATCH compares exact text and serializes with existing profile writers", async (t) => {
  const { service, headers } = await openService(t);
  const path = "/api/profile";
  const patch = (body: unknown) => request(service, path, {
    headers, method: "PATCH", body: JSON.stringify(body),
  });
  const readProfile = async () => (await request(service, path, { headers })).json();
  const soul = "  助手\r\n\n";
  const user = "原稿\n";
  const legacy = await request(service, path, {
    headers, method: "PUT", body: jsonBody({ soul, user }),
  });
  assert.equal(legacy.status, 200);
  assert.deepEqual(await legacy.json(), { soul, user });

  const edit = { field: "soul", text: "草稿", expectedText: soul };
  for (const body of [
    { ...edit, user: "额外字段" },
    { ...edit, field: "instructions" },
    { field: "soul", text: "草稿" },
    { ...edit, expectedText: null },
    { ...edit, text: "非法\0文本" },
    { ...edit, text: "a".repeat(20_001) },
  ]) assert.equal((await patch(body)).status, 400);
  assert.deepEqual(await readProfile(), { soul, user });

  const stale = await patch({ ...edit, expectedText: soul.trim() });
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).code, "PROFILE_VERSION_CONFLICT");
  const concurrent = await Promise.all([patch(edit), patch({ ...edit, text: "另一份草稿" })]);
  assert.deepEqual(concurrent.map((response) => response.status).sort(), [200, 409]);
  const updated = (await concurrent.find((response) => response.ok)!.json()).soul;
  assert.ok([edit.text, "另一份草稿"].includes(updated));
  assert.deepEqual(await readProfile(), { soul: updated, user });

  const manual = request(service, "/api/workspace/files/text", {
    headers, method: "PUT", body: jsonBody({ path: "assistant/USER.md", content: "文件修改", confirmed: true }),
  });
  assert.equal((await manual).status, 200);
  assert.equal((await patch({ field: "user", text: "", expectedText: user })).status, 409);
  const cleared = await patch({ field: "user", text: "", expectedText: "文件修改" });
  assert.equal(cleared.status, 200);
  assert.deepEqual(await cleared.json(), { soul: updated, user: "" });
});

test("assistant instructions model update saves directly to assistant/AGENTS.md without approval", async (t) => {
  const { service, headers } = await openService(t);
  const root = service.layout.workspaceDir;
  const [write] = createWritableFileTools(root, { sessionId: "main", runId: "instructions-direct" },
    root, service.workspaceCommits);
  const tool = instructionsTool(service.layout, write.execute);
  const res = await tool.execute("instructions-edit", { action: "set", content: "model updated rule" },
    undefined, undefined, {} as never);
  assert.equal((res as { isError?: boolean }).isError, undefined);
  assert.deepEqual(await service.actions.snapshotPending(), []);
  const settings = "/api/assistant/instructions";
  assert.deepEqual(await (await request(service, settings, { headers })).json(), {
    instructions: "model updated rule",
    includes: [],
  });
});
