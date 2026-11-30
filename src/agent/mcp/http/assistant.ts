import { Hono } from "hono";
import type { McpService } from "../domain/types.js";
import { McpError } from "../domain/types.js";
import { mcpAssistantOverridesRequest, mcpAssistantServerPatchRequest } from "./mcp-contract.js";

export const createAssistantMcpRoutes = (mcp: McpService) => {
  const app = new Hono();
  app.get("/mcp", async (c) => c.json(await mcp.describeAssistantSelection()));
  app.put("/mcp", async (c) => {
    const parsed = mcpAssistantOverridesRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: "Invalid MCP overrides", code: "INVALID_INPUT" }, 400);
    return c.json(await mcp.updateAssistantOverrides(parsed.data.overrides));
  });
  app.patch("/mcp/:name", async (c) => {
    const parsed = mcpAssistantServerPatchRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) throw new McpError("INVALID_INPUT", "Invalid MCP server selection", 400);
    return c.json(await mcp.setAssistantServerEnabled(c.req.param("name"), parsed.data.enabled));
  });
  return app;
};
