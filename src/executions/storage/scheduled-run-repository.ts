import { randomUUID } from "node:crypto";
import type { ManagedSqliteDatabase } from "../../storage/sqlite-database.js";
import type { SqliteModule } from "../../storage/sqlite-modules.js";
import type { ScheduledRun, ScheduledRunRepository } from "../domain/scheduled-types.js";

export const scheduledRunsModule: SqliteModule = {
  id: "scheduled_runs",
  version: 1,
  tables: ["scheduled_runs"],
  ddl: [
    `CREATE TABLE scheduled_runs (
      run_id TEXT PRIMARY KEY NOT NULL,
      job_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      scheduled_at TEXT NOT NULL,
      prompt TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
      pi_session_id TEXT,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      snapshot TEXT CHECK (snapshot IS NULL OR json_valid(snapshot)),
      result TEXT,
      message TEXT,
      notification TEXT CHECK (notification IS NULL OR json_valid(notification)),
      UNIQUE (job_id, scheduled_at)
    )`,
    "CREATE INDEX scheduled_runs_session ON scheduled_runs (session_id, pi_session_id, started_at DESC)",
    "CREATE INDEX scheduled_runs_state ON scheduled_runs (state, started_at)",
  ],
};

type Row = {
  run_id: string;
  job_id: string;
  session_id: string;
  scheduled_at: string;
  prompt: string;
  state: ScheduledRun["status"];
  pi_session_id: string | null;
  started_at: string;
  ended_at: string | null;
  snapshot: string | null;
  result: string | null;
  message: string | null;
  notification: string | null;
};

const toRun = (row: Row): ScheduledRun => ({
  runId: row.run_id, jobId: row.job_id, sessionId: row.session_id, scheduledAt: row.scheduled_at,
  prompt: row.prompt, status: row.state, piSessionId: row.pi_session_id,
  startedAt: row.started_at, endedAt: row.ended_at, result: row.result,
  snapshot: row.snapshot === null ? null : JSON.parse(row.snapshot),
  output: {
    ...(row.message === null ? {} : { message: row.message }),
    ...(row.notification === null ? {} : { notification: JSON.parse(row.notification) }),
  },
});

export const createScheduledRunRepository = (db: ManagedSqliteDatabase): ScheduledRunRepository => {
  const { database } = db;
  const write = <T>(work: () => T) => db.serialize(() => db.transaction(work));
  const accept = database.prepare(`INSERT INTO scheduled_runs
    (run_id, job_id, session_id, scheduled_at, prompt, state, started_at)
    VALUES (?, ?, ?, ?, ?, 'queued', ?) ON CONFLICT(job_id, scheduled_at) DO NOTHING`);
  const get = database.prepare("SELECT * FROM scheduled_runs WHERE run_id = ?");
  const inFlight = database.prepare("SELECT 1 FROM scheduled_runs WHERE session_id = ? AND state IN ('queued', 'running') LIMIT 1");
  const latest = database.prepare("SELECT * FROM scheduled_runs WHERE job_id = ? ORDER BY rowid DESC LIMIT 1");
  const list = database.prepare("SELECT * FROM scheduled_runs WHERE session_id = ? AND pi_session_id = ?");
  const queued = database.prepare("SELECT * FROM scheduled_runs WHERE state = 'queued' ORDER BY rowid LIMIT ?");
  const start = database.prepare(`UPDATE scheduled_runs SET state = 'running', pi_session_id = ?, started_at = ?
    WHERE run_id = ? AND state = 'queued'`);
  const finish = database.prepare(`UPDATE scheduled_runs SET state = ?, ended_at = ?, snapshot = ?, result = ?, message = ?, notification = ?
    WHERE run_id = ? AND state = 'running'`);
  const cancelQueued = database.prepare(`UPDATE scheduled_runs SET state = 'cancelled', ended_at = ?
    WHERE run_id = ? AND state = 'queued'`);
  const discard = database.prepare(`UPDATE scheduled_runs SET state = CASE WHEN state IN ('queued', 'running') THEN 'cancelled' ELSE state END,
    ended_at = coalesce(ended_at, ?), message = NULL, notification = NULL WHERE session_id = ?`);
  const recover = database.prepare("UPDATE scheduled_runs SET state = 'failed', ended_at = ? WHERE state = 'running'");
  const outputs = {
    message: database.prepare("SELECT * FROM scheduled_runs WHERE message IS NOT NULL ORDER BY rowid LIMIT ?"),
    notification: database.prepare("SELECT * FROM scheduled_runs WHERE notification IS NOT NULL ORDER BY rowid LIMIT ?"),
  };
  const settle = {
    message: database.prepare("UPDATE scheduled_runs SET message = NULL WHERE run_id = ?"),
    notification: database.prepare("UPDATE scheduled_runs SET notification = NULL WHERE run_id = ?"),
  };
  const optionalRun = (row: unknown) => row === undefined ? undefined : toRun(row as Row);

  return {
    accept: ({ jobId, sessionId, scheduledAt, prompt }) => {
      if (!database.isTransaction) throw new Error("Scheduled execution acceptance requires the scheduling transaction");
      accept.run(randomUUID(), jobId, sessionId, scheduledAt, prompt, new Date().toISOString());
    },
    get: (runId) => optionalRun(get.get(runId)),
    hasInFlight: (sessionId) => inFlight.get(sessionId) !== undefined,
    latestForJob: (jobId) => optionalRun(latest.get(jobId)),
    list: (sessionId, piSessionId) => (list.all(sessionId, piSessionId) as unknown as Row[]).map(toRun),
    queued: (limit) => (queued.all(limit) as unknown as Row[]).map(toRun),
    pendingOutput: (channel, limit, exclude) => (outputs[channel].all(limit + exclude.size) as unknown as Row[])
      .filter((row) => !exclude.has(row.run_id)).slice(0, limit).map(toRun),
    start: (runId, piSessionId, at) => write(() => start.run(piSessionId, at, runId).changes === 1),
    finish: (runId, snapshot, result, output) => write(() => finish.run(
      snapshot.status, snapshot.endedAt, JSON.stringify(snapshot), result, output.message ?? null,
      output.notification ? JSON.stringify(output.notification) : null, runId,
    ).changes === 1),
    settleOutput: (runId, channel) => write(() => { settle[channel].run(runId); }),
    cancelQueued: (runId) => write(() => cancelQueued.run(new Date().toISOString(), runId).changes === 1),
    discardSession: (sessionId) => write(() => { discard.run(new Date().toISOString(), sessionId); }),
    recover: (at) => write(() => { recover.run(at); }),
  };
};
