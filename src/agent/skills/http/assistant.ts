import { Hono } from "hono";
import type { SkillsService } from "../domain/service.js";
import { UnknownSkillError } from "../domain/service.js";
import { updateSkillsSchema } from "./schemas.js";

export const createAssistantSkillRoutes = (skills: SkillsService) => {
  const app = new Hono();
  app.get("/skills", async (c) => c.json(await skills.describe()));
  app.get("/skills/:name", async (c) => {
    const name = c.req.param("name");
    if (name.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) return c.json({ error: "Invalid skill name", code: "INVALID_SKILL_NAME" }, 400);
    try {
      return c.json(await skills.describeSkill(name));
    } catch (error) {
      if (error instanceof UnknownSkillError) return c.json({ error: "Skill not found", code: "SKILL_NOT_FOUND" }, 404);
      throw error;
    }
  });
  app.put("/skills", async (c) => {
    const parsed = updateSkillsSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: "Invalid skills", code: "INVALID_REQUEST" }, 400);
    await skills.updateOverrides(parsed.data.overrides);
    return c.json(await skills.describe());
  });
  return app;
};
