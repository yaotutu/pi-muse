# Scheduled tasks and execution records

Create scheduled tasks in chat. Open 「会话详情 → 定时任务」 (Session details → Scheduled tasks) to review the current session’s tasks, and 「会话详情 → 执行记录」 (Session details → Execution records) to see its run history.

## Purpose and Scope {#purpose-and-scope}

- **Scheduled job**: At the scheduled time, Pi Muse starts an independent background run. Multiple jobs in the same session can run concurrently while you continue chatting.
- **Execution records**: Each model run automatically records and persists a sanitized step timeline (tool calls, subagents, approvals, and file commits) without requiring explicit activity registration.

The `schedule` tool lists and cancels jobs in the current session. Android shows that session’s jobs in a read-only list. The Web workbench’s Tasks page lets you view and manage jobs across sessions.

::: tip Difference from agenda items
A scheduled job performs a task for you once it fires; an agenda item only records a schedule, a deadline, and reminders, and it never acts for you when the time comes. See [Agenda, to-dos, and reminders](agenda.md).
:::

## Prerequisites {#prerequisites}

- The phone is connected to the real server as described in [Quick Start](getting-started.md#connect-mobile-client) and uses the Android client matching current source.
- Keep the server running. It scans for due jobs every 30 seconds by default. A one-time job missed during downtime is skipped.
- To create a job, enable the `cron` skill.
- Scheduled execution can use external services and incur model costs.

## View Execution Records {#view-activity-history}

1. Open 「会话详情」 (Session details, `...`) in the top right of the chat and switch to the 「执行记录」 (Execution records) tab.
2. In 「执行记录」, inspect every execution step of the current session as a continuous chronological timeline, and expand an entry to inspect its sanitized steps (excluding internal model reasoning, raw SQL, and raw file contents).
3. Tap any step that links to a pending approval to jump to the matching approval in the 「审批」 tab (default 24-hour approval window; approving resumes execution in place).
4. Load the next page automatically or manually when more runs exist. The list is ordered newest first.

Plain-text replies with zero steps are not recorded here.

## Create and Control Scheduled Jobs {#scheduled-jobs}

1. Open 聊天 (Chat) to enter a session. A new job belongs to the session that creates it.
2. State the job content and its one-time or daily time in a message. Include the conditions for posting to chat or sending an active notification. For example, “Check my to-dos daily at 09:00 and notify me only if any are overdue.”
3. Wait for the model to actually call the `schedule` tool. A successful result should include the job ID and next execution time; a natural-language promise is not a scheduled job.
4. Open 「会话详情 → 定时任务」 to review the current session's jobs: title, time, status, last result, and errors. The list is read-only; when refreshing fails, tap 「读取失败，点此重试」 (Read failed, tap to retry).
5. Pause, resume, cancel, retry a failed job, and delete use the server interfaces `POST /api/jobs/:id/control` (pause/resume/cancel/retry), `PATCH /api/jobs/:id`, and `DELETE /api/jobs/:id`; those actions require confirmation.
6. You can also ask the model in chat to list or cancel current-session jobs. The `schedule` tool has only create, list, and cancel actions; pause, resume, retry, and delete are REST management capabilities, not the same as model-tool capabilities.

A one-time time must include an explicit timezone. A daily job uses `HH:mm`, interpreted in the server local timezone returned by `/api/health`, not the phone timezone. Pause stops future scheduling only; cancel also affects future scheduling, while stopping an in-flight execution requires its run ID; retry starts one real model run for a failed job and does not automatically resend an unknown operation.

## Visible Results {#visible-results}

- Each execution has a record under its owning session ID. The job follows its instructions to decide whether to post to that session and whether to request an active notification. It can choose either output independently.
- A silent run appears only in Execution records. A notification can link to the execution record even when there is no chat message. The default setup has no phone push channel.
- Run status and steps update from real execution. Failure, denial, cancellation, expiry, and interruption are preserved rather than disguised as success.

The default scan period means execution may start slightly later. If a tool result says the outcome is unknown, reread the current state before deciding whether to retry; do not automatically resend a write.

On Android, open More → Scheduled tasks to jump from a user-created task to its owning conversation. If a run is available, tap View latest run to see its status, result, and steps. You can also open the owning conversation from the run detail.

## Limits and Troubleshooting {#limits-and-troubleshooting}

| Symptom | Check | Action |
| --- | --- | --- |
| A job did not run at its time | Whether the server is running, the scan is slightly delayed, or background slots are full | Wait for the next scan or an available background slot. A one-time job that was never handed off during downtime is skipped. |
| A one-time job did not run after restart | Whether it was registered before shutdown or its record shows an interruption | A registered run that had not started will proceed. For an interrupted run, verify its effects before retrying manually. Daily jobs recalculate their next future time. |
| A job failed | Latest result and error state | Failure is not rerun automatically. Verify the impact, then retry through `POST /api/jobs/:id/control`, or create a new job if needed. |
| A daily time behaves unexpectedly | Server timezone returned by `/api/health` | Enter `HH:mm` in server time; do not convert using the phone timezone. |
| An operation result is unknown | Tool result and current-session state | Verify whether the record still exists and its state before retrying. Do not resend automatically. |

When deleting a session, choose whether to delete its scheduled jobs or move them to the default session. Moving keeps their schedule, control state, and latest results. Wait for any job running in that session to finish before moving it. Resetting a session keeps its schedules and stops in-flight runs and pending outputs attached to the old history.

## Schedule sources

Open Tasks on Web or More → Scheduled tasks on Android to see workspace schedules. You can edit user-created tasks and change agenda reminders through their agenda item. System schedules are read-only. Session details shows user tasks owned by that conversation.
