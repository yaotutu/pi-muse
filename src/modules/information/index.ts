import { createInformationService } from "./domain/service.js";
import { createInformationRoutes } from "./http/information.js";
import { createInformationRepository } from "./storage/information-repository.js";
import { createInformationScheduler } from "./domain/scheduler.js";
import { createSmsSubagent } from "./agent/subagent.js";
import { informationEndpoints } from "./http/endpoints.js";
import { smsModule } from "./storage/sms-schema.js";
import type { Capability } from "../contract.js";

export { createInformationBriefingRunner, createInformationRunner } from "./agent/information-runner.js";
export type { SmsSubagentDeps } from "./agent/subagent.js";

export const capability = {
  id: "information",
  createService: createInformationService,
  http: {
    endpoints: informationEndpoints,
    routes: (dependencies) => [{ prefix: "/api/information", app: createInformationRoutes(dependencies) }],
  },
  subagent: createSmsSubagent,
  sqlite: { schema: smsModule, createRepository: createInformationRepository },
  background: createInformationScheduler,
} as const satisfies Capability;
