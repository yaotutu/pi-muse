import { createCompanionService } from "./domain/service.js";
import { createCompanionRoutes } from "./http/companions.js";
import { companionsEndpoints } from "./http/endpoints.js";
import type { Capability } from "../contract.js";

export { createCompanionStore } from "./storage/companions-store.js";

export const capability = {
  id: "companions",
  createService: createCompanionService,
  http: {
    endpoints: companionsEndpoints,
    routes: (dependencies) => [{ prefix: "/api/companions", app: createCompanionRoutes(dependencies.companions) }],
  },
} as const satisfies Capability;
