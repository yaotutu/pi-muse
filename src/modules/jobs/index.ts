import { createJobService } from "./domain/job-service.js";
import { createSchedulesRoutes } from "./http/schedules.js";
import { createJobsRoutes } from "./http/jobs.js";
import { createJobRepository } from "./storage/job-repository.js";
import { createScheduler } from "./domain/scheduler.js";
import { jobsEndpoints } from "./http/endpoints.js";
import { scheduleAgent, scheduleTool } from "./agent/schedule.js";
import { jobsModule } from "./storage/jobs-schema.js";
import type { Capability } from "../contract.js";

export const capability = {
  id: "jobs",
  createService: createJobService,
  http: {
    endpoints: jobsEndpoints,
    routes: (dependencies) => [
      { prefix: "/", app: createJobsRoutes(dependencies) },
      { prefix: "/", app: createSchedulesRoutes(dependencies) },
    ],
  },
  tools: {
    names: scheduleAgent.tools,
    order: 50,
    create: ({ jobs, isSubagent, sessionId }) => isSubagent ? [] : [scheduleTool(jobs, sessionId)],
    promptPath: scheduleAgent.promptPath,
    skill: { name: scheduleAgent.skill, directory: `modules/jobs/agent/skills/${scheduleAgent.skill}` },
  },
  sqlite: { schema: jobsModule, createRepository: createJobRepository },
  background: createScheduler,
} as const satisfies Capability;
