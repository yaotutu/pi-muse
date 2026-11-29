import { createGoalService } from "./domain/goal-service.js";
import { createGoalsRoutes } from "./http/goals.js";
import { createGoalRepository } from "./storage/goal-repository.js";
import { goalsEndpoints } from "./http/endpoints.js";
import { goalAgent, goalTool } from "./agent/goal.js";
import { goalsModule } from "./storage/goals-schema.js";
import type { Capability } from "../contract.js";

export const capability = {
  id: "goals",
  createService: createGoalService,
  http: {
    endpoints: goalsEndpoints,
    routes: (dependencies) => [{ prefix: "/", app: createGoalsRoutes(dependencies) }],
  },
  tools: {
    names: goalAgent.tools,
    order: 60,
    create: ({ goals, recordBusinessReferences }) => goals ? [goalTool(goals, recordBusinessReferences)] : [],
    promptPath: goalAgent.promptPath,
    skill: { name: goalAgent.skill, directory: `modules/goals/agent/skills/${goalAgent.skill}` },
  },
  sqlite: { schema: goalsModule, createRepository: createGoalRepository },
} as const satisfies Capability;
