import { Hono } from "hono";
import type { McpService } from "../domain/types.js";
import { mcpAssistantOverridesRequest } from "./mcp-contract.js";

export const createAssistantMcpRoutes = (mcp: McpService) => {
  const app = new Hono();
  app.get("/mcp", async (c) => c.json(await mcp.describeAssistantSelection()));
  app.put("/mcp", async (c) => {
    const parsed = mcpAssistantOverridesRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: "Invalid MCP overrides", code: "INVALID_INPUT" }, 400);
    return c.json(await mcp.updateAssistantOverrides(parsed.data.overrides));
  });
  return app;
};
