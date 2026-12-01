import { Hono } from "hono";
import type { DataLayout } from "../../../storage/data-layout.js";
import { writeAssistantInstructions } from "../storage/assistant-instructions.js";
import { inspectProfileFile } from "../../../workspace/storage/workspace-document-includes.js";
import { patchInstructionsSchema, saveInstructionsSchema } from "./schemas.js";

export const createAssistantInstructionRoutes = (layout: DataLayout) => {
  const app = new Hono();
  app.get("/instructions", async (c) => {
    const inspected = await inspectProfileFile(layout.assistantInstructionsFile, layout.workspaceDir);
    return c.json({ instructions: inspected.raw, includes: inspected.includes });
  });
  app.put("/instructions", async (c) => {
    const parsed = saveInstructionsSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: "Invalid instructions", code: "INVALID_REQUEST" }, 400);
    await writeAssistantInstructions(layout.assistantInstructionsFile, parsed.data.instructions, undefined, layout.workspaceDir);
    const inspected = await inspectProfileFile(layout.assistantInstructionsFile, layout.workspaceDir);
    return c.json({ instructions: inspected.raw, includes: inspected.includes });
  });
  app.patch("/instructions", async (c) => {
    const parsed = patchInstructionsSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: "Invalid instructions", code: "INVALID_REQUEST" }, 400);
    const { instructions, expectedInstructions } = parsed.data;
    if (!await writeAssistantInstructions(layout.assistantInstructionsFile, instructions, expectedInstructions, layout.workspaceDir)) {
      return c.json({ error: "Assistant instructions version has changed", code: "INSTRUCTIONS_VERSION_CONFLICT" }, 409);
    }
    const inspected = await inspectProfileFile(layout.assistantInstructionsFile, layout.workspaceDir);
    return c.json({ instructions: inspected.raw, includes: inspected.includes });
  });
  return app;
};
