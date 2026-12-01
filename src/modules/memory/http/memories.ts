import { Hono } from "hono";
import type { MemoryService } from "../domain/memory-service.js";
import { MemoryChangedError, MemoryLimitError } from "../domain/memory-service.js";
import type { MemoryItem } from "../domain/types.js";
import { createMemorySchema, deleteMemorySchema, memoriesQuerySchema, updateMemorySchema } from "./schemas.js";

const parseQueryObject = (url: URL): Record<string, string> | undefined => {
  const values: Record<string, string> = {};
  for (const [key, value] of url.searchParams) {
    if (Object.hasOwn(values, key)) return undefined;
    values[key] = value;
  }
  return values;
};

/** 长期记忆（Memories）独立查询、检索、详情、新增、修改与删除接口。 */
export const createMemoriesRoutes = (
  dependencies: { memory: MemoryService },
) => {
  const { memory } = dependencies;
  const app = new Hono();
  app.onError((error, c) => {
    if (error instanceof MemoryChangedError) {
      return c.json({ error: "Memory version has changed", code: "MEMORY_VERSION_CONFLICT" }, 409);
    }
    throw error;
  });

  app.get("/api/memories", async (c) => {
    const raw = parseQueryObject(new URL(c.req.url));
    if (!raw) return c.json({ error: "Invalid memory query", code: "INVALID_REQUEST" }, 400);
    const parsed = memoriesQuerySchema.safeParse(raw);
    if (!parsed.success) return c.json({ error: "Invalid memory query", code: "INVALID_REQUEST" }, 400);

    let items: MemoryItem[];
    if (parsed.data.q) {
      items = await memory.search(parsed.data.q, parsed.data.limit);
    } else {
      items = await memory.list();
    }

    const sortField = parsed.data.sort ?? "updatedAt";
    const sortOrder = parsed.data.order ?? "desc";

    const sorted = [...items];
    sorted.sort((a, b) => {
      const valA = sortField === "createdAt" ? a.createdAt : a.updatedAt;
      const valB = sortField === "createdAt" ? b.createdAt : b.updatedAt;
      const cmp = sortOrder === "asc" ? valA.localeCompare(valB) : valB.localeCompare(valA);
      return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
    });

    return c.json({ memories: sorted });
  });

  app.get("/api/memories/:id", async (c) => {
    const item = await memory.get(c.req.param("id"));
    return item ? c.json(item) : c.json({ error: "Memory not found", code: "MEMORY_NOT_FOUND" }, 404);
  });

  app.post("/api/memories", async (c) => {
    const parsed = createMemorySchema.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: "Invalid memory request", code: "INVALID_REQUEST" }, 400);
    try {
      return c.json(await memory.add(parsed.data.text, parsed.data.source || "Web UI"));
    } catch (error) {
      if (error instanceof MemoryLimitError) return c.json({ error: error.message, code: "MEMORY_CAPACITY_REACHED" }, 409);
      throw error;
    }
  });

  app.patch("/api/memories/:id", async (c) => {
    const parsed = updateMemorySchema.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: "Invalid memory request", code: "INVALID_REQUEST" }, 400);
    const item = await memory.edit(c.req.param("id"), parsed.data.text, parsed.data.expectedVersion);
    return item ? c.json(item) : c.json({ error: "Memory not found", code: "MEMORY_NOT_FOUND" }, 404);
  });

  app.delete("/api/memories/:id", async (c) => {
    const id = c.req.param("id");
    const parsed = deleteMemorySchema.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: "Invalid memory request", code: "INVALID_REQUEST" }, 400);
    const ok = await memory.forget(id, parsed.data.expectedVersion);
    return ok ? c.json({ ok: true as const, id }) : c.json({ error: "Memory not found", code: "MEMORY_NOT_FOUND" }, 404);
  });

  return app;
};
