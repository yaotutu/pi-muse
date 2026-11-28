import { Hono } from "hono";
import type { IdentityService } from "../domain/identity-service.js";
import { identitySchema } from "./schemas.js";

/** 助手身份设置（名字、语气等）。 */
export const createIdentityRoutes = (
  dependencies: { identity: IdentityService },
) => {
  const { identity } = dependencies;
  const app = new Hono();
  app.post("/api/identity", async (c) => {
    const parsed = identitySchema.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: "Invalid identity request", code: "INVALID_REQUEST" }, 400);
    return c.json(await identity.save(parsed.data));
  });
  return app;
};
