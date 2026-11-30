import { Hono } from "hono";
import { AgendaError } from "../domain/errors.js";
import type { AgendaService } from "../domain/service.js";
import {
  agendaCreateSchema,
  agendaItemsQuerySchema,
  agendaReminderInputSchema,
  agendaUpdateSchema,
} from "./agenda-contract.js";

const failure = (error: AgendaError) => {
  const status = error.code === "INVALID_INPUT" ? 400 : error.code === "NOT_FOUND" ? 404 : 400;
  return {
    status,
    body: { error: error.message, code: error.code },
  } as const;
};

const parseQueryObject = (url: URL): Record<string, string> | undefined => {
  const values: Record<string, string> = {};
  for (const [key, value] of url.searchParams) {
    if (Object.hasOwn(values, key)) return undefined;
    values[key] = value;
  }
  return values;
};

/**
 * 日程 HTTP 入口：条目查询、详情、创建、修改、删除，以及提醒的新增、替换与取消。
 * 路由只做协议适配，业务规则与时间换算都在日程领域服务里。
 */
export const createAgendaRoutes = (dependencies: { agenda: AgendaService }) => {
  const app = new Hono();
  const { agenda } = dependencies;

  app.get("/api/agenda/items", async (c) => {
    const raw = parseQueryObject(new URL(c.req.url));
    if (!raw) return c.json({ error: "Invalid agenda query", code: "INVALID_REQUEST" }, 400);
    const parsed = agendaItemsQuerySchema.safeParse(raw);
    if (!parsed.success) return c.json({ error: "Invalid agenda query", code: "INVALID_REQUEST" }, 400);
    try {
      return c.json({ items: await agenda.list(parsed.data) });
    } catch (error) {
      if (error instanceof AgendaError) {
        const mapped = failure(error);
        return c.json(mapped.body, mapped.status);
      }
      throw error;
    }
  });

  app.get("/api/agenda/items/:id", async (c) => {
    const item = await agenda.get(c.req.param("id"));
    return item
      ? c.json(item)
      : c.json({ error: "Agenda item not found", code: "AGENDA_ITEM_NOT_FOUND" }, 404);
  });

  app.post("/api/agenda/items", async (c) => {
    const parsed = agendaCreateSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: "Invalid agenda request", code: "INVALID_REQUEST" }, 400);
    try {
      return c.json(await agenda.create(parsed.data), 201);
    } catch (error) {
      if (error instanceof AgendaError) {
        const mapped = failure(error);
        return c.json(mapped.body, mapped.status);
      }
      throw error;
    }
  });

  app.patch("/api/agenda/items/:id", async (c) => {
    const parsed = agendaUpdateSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: "Invalid agenda request", code: "INVALID_REQUEST" }, 400);
    try {
      const item = await agenda.update(c.req.param("id"), parsed.data);
      return item
        ? c.json(item)
        : c.json({ error: "Agenda item not found", code: "AGENDA_ITEM_NOT_FOUND" }, 404);
    } catch (error) {
      if (error instanceof AgendaError) {
        const mapped = failure(error);
        return c.json(mapped.body, mapped.status);
      }
      throw error;
    }
  });

  app.delete("/api/agenda/items/:id", async (c) => {
    const removed = await agenda.remove(c.req.param("id"));
    return removed
      ? c.json({ ok: true })
      : c.json({ error: "Agenda item not found", code: "AGENDA_ITEM_NOT_FOUND" }, 404);
  });

  app.post("/api/agenda/items/:id/reminders", async (c) => {
    const parsed = agendaReminderInputSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: "Invalid agenda reminder", code: "INVALID_REQUEST" }, 400);
    try {
      const item = await agenda.addReminder(c.req.param("id"), parsed.data);
      return item
        ? c.json(item)
        : c.json({ error: "Agenda item not found", code: "AGENDA_ITEM_NOT_FOUND" }, 404);
    } catch (error) {
      if (error instanceof AgendaError) {
        const mapped = failure(error);
        return c.json(mapped.body, mapped.status);
      }
      throw error;
    }
  });

  app.patch("/api/agenda/items/:id/reminders/:reminderId", async (c) => {
    const parsed = agendaReminderInputSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: "Invalid agenda reminder", code: "INVALID_REQUEST" }, 400);
    try {
      const item = await agenda.replaceReminder(
        c.req.param("id"),
        c.req.param("reminderId"),
        parsed.data,
      );
      return item
        ? c.json(item)
        : c.json({ error: "Agenda item or reminder not found", code: "AGENDA_REMINDER_NOT_FOUND" }, 404);
    } catch (error) {
      if (error instanceof AgendaError) {
        const mapped = failure(error);
        return c.json(mapped.body, mapped.status);
      }
      throw error;
    }
  });

  app.delete("/api/agenda/items/:id/reminders/:reminderId", async (c) => {
    try {
      const item = await agenda.cancelReminder(c.req.param("id"), c.req.param("reminderId"));
      return item
        ? c.json(item)
        : c.json({ error: "Agenda item or reminder not found", code: "AGENDA_REMINDER_NOT_FOUND" }, 404);
    } catch (error) {
      if (error instanceof AgendaError) {
        const mapped = failure(error);
        return c.json(mapped.body, mapped.status);
      }
      throw error;
    }
  });

  return app;
};
