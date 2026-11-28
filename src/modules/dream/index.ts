import { createDreamService } from "./domain/service.js";
import { createDreamRoutes } from "./http/dream.js";
import { createDreamRepository } from "./storage/dream-repository.js";
import { createDreamScheduler } from "./domain/scheduler.js";
import { createDreamSubagent } from "./agent/subagent.js";
import { dreamActionEndpoints, dreamSettingsEndpoints } from "./http/endpoints.js";
import { dreamModule } from "./storage/dream-schema.js";
import type { Capability } from "../contract.js";

export { createDreamProposer } from "./agent/dream-runner.js";

export const capability = {
  id: "dream",
  createService: createDreamService,
  http: {
    endpoints: [...dreamActionEndpoints, ...dreamSettingsEndpoints],
    routes: (dependencies) => [{ prefix: "/", app: createDreamRoutes(dependencies) }],
  },
  subagent: createDreamSubagent,
  sqlite: { schema: dreamModule, createRepository: createDreamRepository },
  background: createDreamScheduler,
} as const satisfies Capability;
