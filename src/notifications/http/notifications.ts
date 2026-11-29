import { Hono } from "hono";
import { z } from "zod";
import type { NotificationService } from "../domain/notification-service.js";
import { notificationQuery } from "../../shared/notification-contract.js";

const idSchema = z.uuid();
const notFound = { error: "Notification not found", code: "NOTIFICATION_NOT_FOUND" };

export const createNotificationRoutes = (notifications: NotificationService) => {
  const app = new Hono();
  app.get("/api/notifications", (c) => {
    const raw = c.req.queries();
    if (Object.values(raw).some((values) => values.length !== 1)) {
      return c.json({ error: "Invalid notification query", code: "INVALID_REQUEST" }, 400);
    }
    const query = notificationQuery.safeParse(c.req.query());
    if (!query.success) return c.json({ error: "Invalid notification query", code: "INVALID_REQUEST" }, 400);
    return c.json(notifications.list(query.data.after ?? 0, query.data.limit ?? 50));
  });
  app.get("/api/notifications/:id", (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    const record = id.success ? notifications.get(id.data) : undefined;
    return record ? c.json(record) : c.json(notFound, 404);
  });
  app.post("/api/notifications/:id/read", async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    const record = id.success ? await notifications.markRead(id.data) : undefined;
    return record ? c.json(record) : c.json(notFound, 404);
  });
  return app;
};
