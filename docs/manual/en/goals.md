# Long-term goals

This guide explains the concept of long-term goals, how goals enter model context, and how to manage them in chat today. It was checked against current server and client source; source inspection is not a live business test or a test of a released APK. Follow the UI and release notes of the version you installed.

## Purpose and Scope {#purpose-and-scope}

Long-term goals are global records and do not belong to any session. Active goals are not preloaded into the prompt; when the `goal` skill is enabled, the model queries global goals on demand through the `goal` tool when planning or answering goal-related questions.

A goal itself does not execute a plan, create scheduled jobs, monitor pages, or call tools automatically. To perform work, explicitly delegate it in chat or create jobs and monitors separately as described in [Scheduled jobs, web monitors, and execution records](tasks-and-monitors.md).

## Prerequisites {#prerequisites}

- The phone is connected to the real server as described in [Quick Start](getting-started.md#connect-mobile-client).
- Use the server’s `/api/goals` endpoints to read or modify goals. See [Daily use](usage.md) for the client's navigation and Settings entries.
- To let the model create, list, toggle milestones, or change goal status in chat, keep the `goal` skill enabled. Built-in skills are enabled by default.

## Manage Goals in Chat {#manage-goals-in-chat}

1. In any session chat, explicitly ask the model to act on goals, for example “Create a goal: clear the inbox weekly, with two milestones” or “Change goal ×× to paused”.
2. The model executes through the `goal` tool; the tool result is authoritative. A verbal promise is not proof of creation or change — ask the model to list goals again to verify.
3. Provide a non-empty title when creating a goal. Each milestone you provide also needs a non-empty title. Changes made in any session update the same global record.

Using the `goal` tool in chat is model execution and incurs model-call costs. When a write result is unknown, ask for a read-back of the list and verify before issuing the instruction again; do not repeat the same command in a loop.

In the Web workbench, select a goal name in the assistant’s reply to preview its current status and milestones. Select 「查看详情」 (View details) to open that goal, then 「返回聊天」 (Back to chat) to return to your reading position. If the goal was deleted, the original message remains readable and the preview reports that the goal is gone.

## Visible Results {#visible-results}

- A new goal is saved as a global goal with the initial status 「进行中」 (in progress).
- The `goal` tool lists goals in every status and their milestone progress on demand.
- Milestone checks change the progress and next unfinished milestone returned by the next query.
- Setting a goal to 「已完成」 automatically checks every unfinished milestone. Conversely, checking every milestone does not automatically complete the goal; completion requires an explicit status change.

## Limits and Troubleshooting {#limits-and-troubleshooting}

| Symptom | Check | Action |
| --- | --- | --- |
| Cannot find a goals page | Current client navigation | Use the 「目标」 (Goals) page in the Web workbench. On Android, manage goals in chat. The server also exposes the `/api/goals` endpoints. |
| A goal is missing from a reply | Whether the assistant queried goals | Ask the assistant to list your goals. You can specify the status you want to see. |
| You want to change a goal’s title, description, or category | Which entry point you are using | Use the goal update endpoint under `/api/goals`. The chat tool supports creating and listing goals, toggling milestones, and changing status. |
| All milestones are checked but the goal is not completed | The goal status | Milestones never complete the goal automatically. Explicitly change its status to 「已完成」. |
| The model claims creation but nothing changed | Tool receipts and read-back | Trust the goal list read back from the server. For an unknown result, verify first; do not resend automatically. |
| Goals remain visible after switching sessions | Whether the goal is global | This is expected. Global goals affect all sessions, and deleting a session does not delete goals. |
