# Pi Muse Manual

This manual introduces installation, connection, daily use, and security boundaries for the Pi Muse server and clients. The current client is the standalone Flutter Android client (`pi-muse-flutter`); the old React Native client is retired. It is checked against the current repository source; current source does not automatically equal a released package. Check your client build's actual release notes for its supported capabilities.

## Where to Start {#where-to-start}

- [Quick Start](getting-started.md): install the server, connect the Android client, send a message, and receive a reply.
- [Conversations and sessions](conversations-and-agents.md): send and stop conversations, switch sessions, reset chat history, and delete sessions.
- [Specialized Subagents](subagents.md): understand the 5 built-in subagents, automatic routing, rule editing, and configuration inspection.
- [Instructions and prompts](instructions.md): three-layer prompt structure, the four managed workspace documents, and top-of-file Frontmatter `include:` splitting.
- [Attachments, files, and approvals](files-and-approvals.md): distinguish message attachments, workspace files, and human approval for controlled writes.
- [Tasks and webpage monitors](tasks-and-monitors.md): manage scheduled jobs and webpage monitors through chat tools, and review execution records.
- [Agenda, to-dos, and reminders](agenda.md): manage calendar schedules, to-dos, deadlines, and reminders on the 「日程」 page, or let the assistant record items in chat.
- [Goals and milestones](goals.md): the concept of long-term goals, model-context injection, and chat-based management, distinguished from scheduled execution.
- [Memory and Dream](memory-and-dream.md): manage long-term memory, configure consolidation, and review pending suggestions.
- [Profile and settings](profile-and-settings.md): manage appearance, server connection, MCP servers, subagents, SMS sync, and app updates, and find the server-side controls for assistant profiles and companions.
- [Core Capabilities](usage.md): overview of tasks, goals, memory, browser, and data boundaries.
- [Configuration](configuration.md): look up server configuration fields and the data directory.
- [Real Browser](browser.md): operate the headed GUI Chrome across mobile/desktop `/browser` and slim Docker deployment.
- [Development](development.md): local documentation site, business development, and API documentation entry points.
- [FAQ](troubleshooting.md): diagnose connections, AccessKeys, models, attachments, and approvals.

The repository's `web/` directory is used for HTTP/SSE integration testing; the current product client is a standalone Flutter Android app. For API integration, use the running server's `/docs` and `/openapi.json` as the authoritative references.
