import { Hono } from "hono";
import type { IdentityService } from "../domain/identity-service.js";
import type { IdentitySnapshotDto } from "./schemas.js";

/** 工作台首屏的助手身份快照。 */
export const createSnapshotRoute = (
  dependencies: { identity: IdentityService },
) => {
  const { identity } = dependencies;
  const app = new Hono();
  app.get("/api/identity", async (c) => {
    const identityState = await identity.get();
    const snapshot: IdentitySnapshotDto = {
      identity: identityState,
    };
    return c.json(snapshot);
  });
  return app;
};
