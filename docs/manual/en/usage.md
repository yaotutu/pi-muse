# Core Capabilities

This page keeps only capability entry points. Detailed procedures live in their dedicated guides so the same workflow is not maintained twice.

## Conversations and Sessions {#conversations-and-agents}

The client's primary destinations are 聊天 (Chat), 日程 (Agenda), and 设置 (Settings). They appear in the bottom bar in phone portrait and in a left rail in wider windows. Chat opens the current session, and the session list lets you create or switch sessions. The server retains topic-session foundations with isolated chat histories and active runs, while assistant instructions and skill switches are shared globally. All sessions share one flat workspace. Chat supports streaming replies, stopping, and stop-and-send; see [Conversations](conversations-and-agents.md) and [Instructions and prompts](instructions.md). Current source capabilities do not mean the installed APK has been updated; check its Release.

## Attachments, Files, and Approvals {#files-and-approvals}

Message attachments enter model context with chat history; workspace files are persistent server files that the client can browse and preview. The model's ordinary `write` / `edit` calls on workspace files land directly on disk and are no longer gated by per-operation approval; controlled writes (for example `skills.save`) keep the complete before/after diff and require a separate human confirmation each time, valid for 24 hours by default. For their entry points, limits, and dangerous operations, see [Attachments, files, and approvals](files-and-approvals.md).

## Agenda and Reminders {#agenda}

「日程」 (Agenda) is a primary client entry. One item carries a schedule, a deadline, and reminders at the same time; the three are independent and each may be empty. Items live on the server, and chat can record or change them for you. See [Agenda, to-dos, and reminders](agenda.md) for the entry points, reminder rules, and limits.

## Tasks, Goals, and Memory {#tasks-goals-and-memory}

- [Tasks and webpage monitors](tasks-and-monitors.md): create jobs and monitors through chat, and review the current session's jobs and monitors under 「会话详情 → 定时任务」.
- [Goals and milestones](goals.md): the client has no dedicated goals page; manage long-term goals and milestones through the `goal` tool in chat, separately from scheduled task execution.
- [Memory and Dream](memory-and-dream.md): long-term memory search and management, plus separately configured consolidation. The client has no management page, so use the server interfaces.

## Profile and Settings {#profile-and-settings}

The Settings screen currently offers appearance, server connection, MCP servers, subagents, SMS sync, and app updates. Assistant identity, persona, user profile, assistant companions, and goals stay on the server and are maintained through the entries described in [Profile and settings](profile-and-settings.md).

## Browser {#browser}

The server provides a full headed Google Chrome browser, with availability and target boundaries controlled by configuration. See the [Real Browser Guide](browser.md). The web workspace obtains a one-time ticket via `POST /api/browser/viewer-ticket` to open `/browser/launch` into the responsive `/browser` page (with dynamic mobile/desktop viewports, touch scrolling, native IME input, and handoff completion). The client itself has no built-in browser page; see [Profile and settings](profile-and-settings.md) for the entry point.

## Data and Network {#data-and-network}

The server instance directory stores plaintext conversations, memory, and credentials, so protect the directory and backups. Model requests send the content required by the current task to the configured external model service. HTTP can be used to connect, but it does not encrypt the AccessKey, Token, or conversation content. For more settings, see [Configuration](configuration.md).
