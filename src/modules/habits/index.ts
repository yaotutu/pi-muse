import { createHabitsService } from "./domain/service.js";
import { createHabitsRoutes } from "./http/habits.js";
import { createHabitsRepository } from "./storage/habits-repository.js";
import { createHabitsScheduler } from "./domain/scheduler.js";
import { createHabitsSubagent } from "./agent/subagent.js";
import { habitsEndpoints } from "./http/endpoints.js";
import { habitsModule } from "./storage/habits-schema.js";
import type { Capability } from "../contract.js";

export { createHabitConsolidationRunner, habitOperationsArraySchema } from "./agent/habit-runner.js";

export const capability = {
  id: "habits",
  createService: createHabitsService,
  http: {
    endpoints: habitsEndpoints,
    routes: (dependencies) => [{ prefix: "/api/habits", app: createHabitsRoutes(dependencies) }],
  },
  subagent: createHabitsSubagent,
  sqlite: { schema: habitsModule, createRepository: createHabitsRepository },
  background: createHabitsScheduler,
} as const satisfies Capability;
