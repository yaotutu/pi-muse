import type { Capability } from "../contract.js";
import { createAgendaSubagent } from "./agent/subagent.js";
import { createAgendaScheduler } from "./domain/scheduler.js";
import { createAgendaService } from "./domain/service.js";
import { createAgendaRoutes } from "./http/agenda.js";
import { agendaEndpoints } from "./http/endpoints.js";
import { createAgendaRepository } from "./storage/agenda-repository.js";
import { agendaSqliteModule } from "./storage/agenda-schema.js";

export type { AgendaSubagentDeps } from "./agent/subagent.js";

export const capability = {
  id: "agenda",
  createService: createAgendaService,
  sqlite: { schema: agendaSqliteModule, createRepository: createAgendaRepository },
  http: {
    endpoints: agendaEndpoints,
    routes: (dependencies) => [{ prefix: "/", app: createAgendaRoutes(dependencies) }],
  },
  businessReferences: [{ kind: "agenda_item", readOperationId: "getAgendaItem" }],
  subagent: createAgendaSubagent,
  background: createAgendaScheduler,
} as const satisfies Capability;
