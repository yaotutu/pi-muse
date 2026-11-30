import { Hono, type Context } from "hono";
import { HealthRecordConflict, InvalidRecordDetails, type HealthService } from "../domain/service.js";
import { profilePatchSchema, recordCreateSchema, versionedRecordPatchSchema, recordListQuery, recordId } from "./health-contract.js";

const invalid = (c: Context) => c.json({ error: "Invalid health request", code: "INVALID_REQUEST" }, 400);
const missing = (c: Context) => c.json({ error: "Health record not found", code: "HEALTH_RECORD_NOT_FOUND" }, 404);
export const createHealthRoutes = (health: HealthService) => {
  const app = new Hono();
  app.use("/api/health/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  app.get("/api/health/profile", async (c) => c.json(await health.getProfile()));
  app.patch("/api/health/profile", async (c) => {
    const parsed = profilePatchSchema.safeParse(await c.req.json().catch(() => undefined));
    return parsed.success ? c.json(await health.updateProfile(parsed.data)) : invalid(c);
  });
  app.get("/api/health/records", async (c) => {
    const query = new URL(c.req.url).searchParams;
    if (new Set(query.keys()).size !== query.size) return invalid(c);
    const parsed = recordListQuery.safeParse(Object.fromEntries(query));
    if (!parsed.success) return invalid(c);
    return c.json({ records: await health.list(parsed.data) });
  });
  app.post("/api/health/records", async (c) => {
    const parsed = recordCreateSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return invalid(c);
    try {
      return c.json(await health.create(parsed.data), 201);
    } catch (error) {
      if (error instanceof InvalidRecordDetails) return invalid(c);
      throw error;
    }
  });
  app.get("/api/health/records/:id", async (c) => {
    const id = recordId.safeParse(c.req.param("id"));
    const record = id.success ? await health.get(id.data) : undefined;
    return record ? c.json(record) : missing(c);
  });
  app.patch("/api/health/records/:id", async (c) => {
    const id = recordId.safeParse(c.req.param("id"));
    if (!id.success) return missing(c);
    const parsed = versionedRecordPatchSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return invalid(c);
    try {
      const { expectedVersion, ...patch } = parsed.data;
      const record = await health.update(id.data, patch, expectedVersion);
      return record ? c.json(record) : missing(c);
    } catch (error) {
      if (error instanceof HealthRecordConflict) {
        return c.json({ error: "Health record changed", code: "HEALTH_RECORD_CONFLICT" }, 409);
      }
      if (error instanceof InvalidRecordDetails) return invalid(c);
      throw error;
    }
  });
  app.delete("/api/health/records/:id", async (c) => {
    const id = recordId.safeParse(c.req.param("id"));
    return id.success && await health.remove(id.data) ? c.body(null, 204) : missing(c);
  });
  return app;
};
