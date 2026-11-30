import assert from "node:assert/strict";
import { test } from "node:test";
import { createJobsRoutes } from "../../src/modules/jobs/http/jobs.js";
import { createJobService } from "../../src/modules/jobs/domain/job-service.js";
import type { Job } from "../../src/modules/jobs/domain/types.js";
import type { JobRepository } from "../../src/modules/jobs/domain/ports.js";

test("POST /api/jobs/:id/control resumes schedules without opening their conversations", async () => {
  let items: Job[] = [];
  const repository: JobRepository = {
    read: async () => structuredClone(items),
    update: async <T>(change: (items: Job[]) => { items?: Job[]; result: T }) => {
      const changed = change(structuredClone(items));
      if (changed.items) items = changed.items;
      return changed.result;
    },
  };
  const jobs = createJobService(repository);

  // 创建一个归属于 agent-a 的 paused 任务
  const jobInAgentA = await jobs.add("task in agent a", true, "12:00", "agent-a");
  await jobs.control(jobInAgentA.id, "pause");
  assert.equal((await jobs.get(jobInAgentA.id))?.controlState, "paused");

  // 创建一个缺省归属 (main) 的 paused 任务
  const jobInMain = await jobs.add("task in main", true, "13:00", "main");
  await jobs.control(jobInMain.id, "pause");
  assert.equal((await jobs.get(jobInMain.id))?.controlState, "paused");

  const app = createJobsRoutes({
    jobs,
    conversationHub: { forSession: () => { throw new Error("Schedule controls must not open a conversation"); } } as never,
  });
  for (const job of [jobInAgentA, jobInMain]) {
    const response = await app.request(`/api/jobs/${job.id}/control`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "resume" }),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).enabled, true);
  }
});
