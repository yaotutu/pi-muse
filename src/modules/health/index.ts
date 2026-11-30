import type { Capability } from "../contract.js";
import { createHealthService } from "./domain/service.js";
import { createHealthSubagent } from "./agent/subagent.js";
import { createHealthRoutes } from "./http/health.js";
import { healthEndpoints } from "./http/endpoints.js";
import { createHealthRepository, healthSqliteModule } from "./storage/health-repository.js";

export type { HealthSubagentDeps } from "./agent/subagent.js";
export const capability = {
  id: "health",
  createService: createHealthService,
  sqlite: { schema: healthSqliteModule, createRepository: createHealthRepository, database: "private" },
  http: { endpoints: healthEndpoints, routes: ({ health }) => [{ prefix: "/", app: createHealthRoutes(health) }] },
  businessReferences: [{ kind: "health_record", readOperationId: "getHealthRecord" }],
  subagent: createHealthSubagent,
} as const satisfies Capability;
