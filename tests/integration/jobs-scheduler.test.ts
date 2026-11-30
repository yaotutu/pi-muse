import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { createJobRepository } from "../../src/modules/jobs/storage/job-repository.js";
import { openSqliteDatabase } from "../../src/storage/sqlite-database.js";
import { ensureSqliteModules } from "../../src/storage/sqlite-modules.js";
import { jobsModule } from "../../src/modules/jobs/storage/jobs-schema.js";
import { createJobService } from "../../src/modules/jobs/domain/job-service.js";
import { createScheduler } from "../../src/modules/jobs/domain/scheduler.js";
import { createScheduledRunRepository, scheduledRunsModule } from "../../src/executions/storage/scheduled-run-repository.js";

const fixture = async (t: TestContext) => {
  const directory = await mkdtemp(join(tmpdir(), "pi-muse-scheduler-"));
  const db = await openSqliteDatabase(join(directory, "main.sqlite"));
  t.after(async () => {
    try { await db.close(); }
    finally { await rm(directory, { recursive: true, force: true }); }
  });
  await db.serialize(() => ensureSqliteModules(db, [jobsModule, scheduledRunsModule]));
  const runs = createScheduledRunRepository(db);
  const jobs = createJobService(createJobRepository(db), runs.latestForJob);
  return { db, jobs, runs };
};

const dueAt = new Date(0).toISOString();
const neverBlocked = () => false;

test("acceptance and schedule advancement roll back together and repeated scans do not create another occurrence", async (t) => {
  const { jobs, runs } = await fixture(t);
  const job = await jobs.add("do work", false, dueAt, "session-a");
  assert.throws(() => runs.accept({ jobId: job.id, sessionId: "session-a", scheduledAt: dueAt, prompt: job.prompt }), /transaction/);
  await assert.rejects(jobs.dispatchDue(new Date(), (dispatch) => {
    runs.accept(dispatch);
    throw new Error("write interrupted");
  }, neverBlocked), /write interrupted/);
  assert.equal(runs.latestForJob(job.id), undefined);
  assert.equal((await jobs.get(job.id))?.enabled, true);

  assert.equal(await jobs.dispatchDue(new Date(), runs.accept, (sessionId) => sessionId === "session-a"), 0);
  await jobs.update(job.id, { prompt: "updated prompt" });
  const counts = await Promise.all([1, 2].map(() => jobs.dispatchDue(new Date(), runs.accept, neverBlocked)));
  assert.deepEqual(counts, [1, 0]);
  const run = runs.latestForJob(job.id)!;
  assert.equal(run.sessionId, "session-a");
  assert.equal(run.prompt, "updated prompt");
  assert.equal(run.status, "queued");
  assert.equal((await jobs.get(job.id))?.enabled, false);
  await jobs.dispatchDue(new Date(), runs.accept, neverBlocked);
  assert.equal(runs.latestForJob(job.id)?.runId, run.runId);
});

test("recovery retains accepted work and an interrupted run requires a new explicit retry", async (t) => {
  const { db, jobs, runs } = await fixture(t);
  const job = await jobs.add("interrupted", false, dueAt);
  const waiting = await jobs.add("waiting", false, dueAt);
  await jobs.dispatchDue(new Date(), runs.accept, neverBlocked);
  const first = runs.latestForJob(job.id)!;
  await runs.start(first.runId, "history", new Date().toISOString());
  const reopened = createScheduledRunRepository(db);
  await reopened.recover(new Date().toISOString());
  assert.equal(reopened.get(first.runId)?.status, "failed");
  assert.equal(reopened.latestForJob(waiting.id)?.status, "queued");
  assert.equal(await jobs.dispatchDue(new Date(), reopened.accept, neverBlocked), 0);
  assert.equal((await jobs.control(job.id, "retry")).ok, true);
  const restartedJobs = createJobService(createJobRepository(db), reopened.latestForJob);
  await restartedJobs.reconcileOnStart();
  assert.equal(await restartedJobs.dispatchDue(new Date(), reopened.accept, neverBlocked), 1);
  assert.notEqual(reopened.latestForJob(job.id)?.runId, first.runId);
  assert.equal(reopened.latestForJob(job.id)?.status, "queued");
});

test("scheduler scans once at a time, survives a failed handoff, and drains on close", async (t) => {
  let scans = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const scheduler = createScheduler({ schedulerIntervalMs: 5 }, async () => {
    if (++scans === 1) throw new Error("transient error");
    await gate;
  });
  t.after(async () => { release(); await scheduler.close(); });
  assert.equal(scans, 0);
  scheduler.start();
  scheduler.start();
  for (let i = 0; i < 100 && scans < 2; i++) await sleep(5);
  await sleep(20);
  assert.equal(scans, 2);
  let closed = false;
  const closing = scheduler.close();
  void closing.then(() => { closed = true; });
  assert.equal(scheduler.close(), closing);
  await Promise.resolve();
  assert.equal(closed, false);
  release();
  await closing;
  scheduler.start();
  await sleep(20);
  assert.equal(scans, 2);
});
