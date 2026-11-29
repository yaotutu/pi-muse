# Scheduled jobs, web monitors, and execution records

This guide explains the entries for scheduled jobs, web monitors, and execution records. Create a job or monitor in chat, then open 「会话详情 → 定时任务」 (Session details → Schedules) to review the jobs and monitors of the current session; the execution process of the current session is visible under 「会话详情 → 执行记录」 (Session details → Execution records). This page is checked against current server and client source; it is not a test of a released APK.

## Purpose and Scope {#purpose-and-scope}

- **Scheduled job**: At the scheduled time, Pi Muse submits the job text as a user message to the origin session's current conversation and starts a real model run.
- **Web monitor**: The server periodically fetches one public HTTP(S) page and notifies the origin session when content changes or a keyword changes from not matched to matched.
- **Execution records**: Each model run automatically records and persists a sanitized step timeline (tool calls, subagents, approvals, and file commits) without requiring explicit activity registration.

The chat `schedule` and `monitor` tools list and control records only in the current session and do not accept a cross-session target. The Android 「定时任务」 tab in session details shows the current session’s jobs and monitors. It updates after changes and supports pull to refresh. The Web workbench’s Tasks page shows and manages records across sessions. The Android list is read-only, and pause, resume, cancel, retry, and delete stay on the server REST interfaces (`/api/jobs`, `/api/monitors`), so inspecting or managing each record does not require a model run. There is no bottom Tasks aggregate page or topic-session picker.

::: tip Difference from agenda items
A scheduled job performs a task for you once it fires; an agenda item only records a schedule, a deadline, and reminders, and it never acts for you when the time comes. See [Agenda, to-dos, and reminders](agenda.md).
:::

## Prerequisites {#prerequisites}

- The phone is connected to the real server as described in [Quick Start](getting-started.md#connect-mobile-client) and uses the Android client matching current source.
- The server must keep running. By default it scans jobs every 30 seconds and web monitors every 60 seconds. A one-time job that expires while the service is stopped is not caught up.
- Creating a job requires the current session's `cron` skill; creating a monitor requires the `monitor` skill. Re-enable either skill if it was disabled.
- Due jobs and monitor checks may access external networks and incur model costs. Monitors access only public HTTP(S), and fetched content is untrusted data.

## View Execution Records {#view-activity-history}

1. Open 「会话详情」 (Session details, `...`) in the top right of the chat and switch to the 「执行记录」 (Execution records) tab.
2. In 「执行记录」, inspect every execution step of the current session as a continuous chronological timeline, and expand an entry to inspect its sanitized steps (excluding internal model reasoning, raw SQL, and raw file contents).
3. Tap any step that links to a pending approval to jump to the matching approval in the 「审批」 tab (default 24-hour approval window; approving resumes execution in place).
4. Load the next page automatically or manually when more runs exist. The list is ordered newest first.

Plain-text replies with zero steps are not recorded here.

## Create and Control Scheduled Jobs {#scheduled-jobs}

1. Open 聊天 (Chat) to enter a session. A new job belongs to the session that creates it.
2. State the job content and its one-time or daily time in a message. For example: “Create a daily job at 09:00 to summarize today's todo items” or “Create a one-time job tomorrow at 09:00 Shanghai time to remind me to review the checklist.”
3. Wait for the model to actually call the `schedule` tool. A successful result should include the job ID and next execution time; a natural-language promise is not a scheduled job.
4. Open 「会话详情 → 定时任务」 to review the current session's jobs: title, time, status, last result, and errors. The list is read-only; when refreshing fails, tap 「刷新失败，点此重试」 (Refresh failed, tap to retry).
5. Pause, resume, cancel, retry a failed job, and delete use the server interfaces `POST /api/jobs/:id/control` (pause/resume/cancel/retry), `PATCH /api/jobs/:id`, and `DELETE /api/jobs/:id`; those actions require confirmation.
6. You can also ask the model in chat to list or cancel current-session jobs. The `schedule` tool has only create, list, and cancel actions; pause, resume, retry, and delete are REST management capabilities, not the same as model-tool capabilities.

A one-time time must include an explicit timezone. A daily job uses `HH:mm`, interpreted in the server local timezone returned by `/api/health`, not the phone timezone. Pause stops future scheduling only; cancel is not the stop button for an executing chat run; retry starts one real model run for a failed job and does not automatically resend an unknown operation.

## Create and Control Web Monitors {#web-monitors}

1. Open 聊天 (Chat) to enter a session. Monitor notifications go to the origin session.
2. Provide a public HTTP(S) URL, trigger condition, and check interval of at least five minutes. For example: “Monitor `https://example.com/product` and notify me when ‘restock’ appears; check every 5 minutes.”
3. There are only two trigger conditions: `change` means the content fingerprint changes; `contains` means a specified keyword changes from not matched to matched and requires a keyword.
4. Wait for the model to actually call the `monitor` tool, then use its list result to check the condition, interval, accumulated checks, and errors. 「会话详情 → 定时任务」 can refresh the view of the current session's monitors with their title, status, condition, and errors; that page is read-only, while pause, resume, stop, and delete use the server interfaces `POST /api/monitors/:id/control` (pause/resume/stop) and `DELETE /api/monitors/:id` and require confirmation.
5. The `monitor` tool in chat can also list, pause, resume, and stop current-session monitors, but has no delete action. Stop is terminal; create a new monitor to continue.

For `change`, the first check only establishes a baseline and does not notify; later fingerprint changes do. For `contains`, continued matches do not repeat notifications—only a transition from not matched to matched does. Pause or stop affects future checks only; it does not start an immediate check or remove an already observed fact.

## Visible Results {#visible-results}

- After a job fires, the origin session's chat receives a user message beginning with 「⏰ [定时任务]」 and starts a real model run.
- When a monitor matches, the origin session receives a notification beginning with 「📡 [监控]」.
- Run status and steps update from real execution. Failure, denial, cancellation, expiry, and interruption are preserved rather than disguised as success.

The default scan period means execution may start slightly later. If a tool result says the outcome is unknown, reread the current state before deciding whether to retry; do not automatically resend a write.

## Limits and Troubleshooting {#limits-and-troubleshooting}

| Symptom | Check | Action |
| --- | --- | --- |
| A job did not run at its time | Whether the server is running, the origin session is busy, or the scan is only slightly delayed | Wait for the next scan. A busy conversation delays the job. A one-time job missed during downtime is not caught up. |
| A one-time job did not run after restart | Whether its time expired | Expired jobs are not caught up; create a new one if needed. A daily job recalculates its next future time. |
| A job failed | Latest result and error state | Failure is not rerun automatically. Verify the impact, then retry through `POST /api/jobs/:id/control`, or create a new job if needed. |
| A daily time behaves unexpectedly | Server timezone returned by `/api/health` | Enter `HH:mm` in server time; do not convert using the phone timezone. |
| A monitor does not notify | Condition, latest check, fetch error, and server state | `change` does not notify on the baseline or unchanged content; `contains` does not repeat while a match continues. |
| Monitor fetching fails | Whether the URL is public HTTP(S), reachable, and web tools are enabled | Fix the link or retry later. The error remains until the next successful check. |
| The old task aggregate page is missing | The client has no dedicated task management page | Review the current session's jobs and monitors under 「会话详情 → 定时任务」; pause, resume, cancel, retry, and delete use the server `/api/jobs` and `/api/monitors` interfaces; execution history is in the 「会话详情 → 执行记录」 tab. |
| An operation result is unknown | Tool result and current-session state | Verify whether the record still exists and its state before retrying. Do not resend automatically. |

When you delete a session, the confirmation lists its jobs and monitors. Check 「一并删除任务和监控」 (delete jobs and monitors too), or keep them and move them to the default session. Kept schedules retain their timing, control state, latest result, and pending monitor notifications. If a job is running in that session, wait for it to finish before choosing to keep the schedules. Resetting a session clears its history and keeps its schedules.
