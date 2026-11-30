<div align="center">

<img src="docs/assets/brand/client/icon.png" width="112" alt="Pi Muse penguin">

# Pi Muse

[English](README.md) | [简体中文](README.zh-CN.md)

**A self-hosted AI assistant for your everyday work, built on [pi](https://github.com/earendil-works/pi)**

Chat, read, remember, and follow through on plans—with a native mobile app and a server you control.

**[Download Android APK](https://github.com/yaotutu/pi-muse-flutter/releases/latest/download/app-release.apk)** · [Mobile app](https://github.com/yaotutu/pi-muse-flutter) · [User manual](docs/manual/en/index.md)

[What it does](#what-it-does) · [Quick start](#quick-start) · [Safety and privacy](#safety-and-privacy) · [Development](#development-and-api)

</div>

See the [Flutter client](https://github.com/yaotutu/pi-muse-flutter) for connection and usage instructions. Check the [release notes](https://github.com/yaotutu/pi-muse-flutter/releases/latest) for your installed version.

## What it does

Pi Muse is a personal, single-user assistant, not a team platform or a chat-platform bot. The server runs the model and background work; the phone gives you a place to talk, read, review changes, and manage the results.

- **One assistant, multiple conversations.** The Flutter app opens the main chat. Use the sidebar to create and switch topic sessions. Stream replies, send attachments, inspect execution records, and leave message feedback. Sessions have separate histories and share assistant settings, skills, and workspace files.
- **Scheduled tasks.** Create one-time or daily jobs through chat. Open a session’s details to see its scheduled tasks.
- **Agenda, to-dos, and reminders.** One list of items carries calendar schedules, deadlines, and reminders. The Flutter app has a dedicated 「日程」 page, and chat can record or update items for you. When a reminder is due, the server records it as triggered and posts a message in the main conversation. The default setup has no phone push channel.
- **Memory, instructions, and specialized Subagents.** The server manages assistant and user profiles, shared instructions, skills, and long-term memory. Flutter Settings includes Subagent and MCP management. Optional Dream maintenance consolidates memories and proposes follow-up items for review.

### Review workspace changes and approvals

The model can read and write files within the workspace. Writes check the file version and appear in execution records. Controlled actions such as saving a skill require a full preview and explicit human approval bound to the reviewed version.

### Background work, with clear limits

The server must stay running for scheduled tasks. You can schedule **one-time and daily** jobs. Jobs run in the background, even while you chat in the same session. Each job can post to chat, request a notification, or run silently. A one-time job missed during downtime is skipped. A failed job requires a manual retry.

Android SMS sync requires system permission. The first upload can enable the SMS Subagent. Important notifications are appended to `main`. See the [Flutter client](https://github.com/yaotutu/pi-muse-flutter) for sync and history import.

### A real browser when you need it

With browser tools enabled and a suitable Chrome installation (or `tools.browser.cdpUrl`), Pi Muse operates a **full, headed graphical Google Chrome**, never a headless substitute. Both mobile phones and desktop browsers use `/browser` (or the `web/` Browser workbench) over `/ws/browser`—complete with mobile/desktop viewport switching, touch scrolling & pinch-zoom, native IME text input, real-time file choosers/downloads, and `request_handoff` prompts. No separate VNC or noVNC gateway is needed, and the same unified endpoints work over both HTTP and HTTPS. Follow the [Real Browser Guide](docs/manual/en/browser.md) for local and Docker deployment details.

## Quick start

### 1. Run your server

Use Node.js **24.18.0+**, the pnpm version declared in `package.json`, and a model endpoint compatible with Pi Muse's configured pi provider. The current adapter uses pi's `openai-completions` API: an “OpenAI-compatible” label alone does not guarantee that every provider, model, or feature will work. Image understanding also requires a vision-capable model; Pi Muse does not automatically switch models.

On the host that will run the server:

```sh
git clone https://github.com/yaotutu/pi-muse.git
cd pi-muse
pnpm install --frozen-lockfile
mkdir -p .pi-muse
cp -n config.example.json .pi-muse/config.json
chmod 600 .pi-muse/config.json
```

If the configuration already exists, edit it instead of replacing it. Before starting, set a strong random `server.accessKey` and your `model.baseUrl`, `model.id`, and `model.apiKey` in `.pi-muse/config.json`. Use the API base URL, not a full `/chat/completions` endpoint. See [Configuration](docs/manual/en/configuration.md) for model limits and optional tools.

```sh
pnpm build
pnpm start
```

The default API port is `12330`. Open `http://127.0.0.1:12330/docs` on the server host for the running instance's API documentation. For source development, use `pnpm dev` instead.

For headless Linux servers, follow [Real Browser Guide](docs/manual/en/browser.md) to run the slim `Xvfb + Chrome + Node` Docker image. It uses the same default host API port, so do not start it alongside the local server on that port.

### 2. Connect your phone

1. [Download the latest stable Android APK](https://github.com/yaotutu/pi-muse-flutter/releases/latest/download/app-release.apk), install it, and open Pi Muse. No rebuild is needed for your own server.
2. On first launch, enter your connection details. To edit an existing connection, open **Settings → Server connection**.
3. Enter the server's base address reachable from the phone, such as `http://192.168.1.100:12330`, and your `server.accessKey`—not the model API key. Do not append `/api` or `/docs`. On a physical phone, `localhost` refers to the phone itself.
4. Tap **Connect** on first launch or **Save & connect** when editing an existing connection.
5. Open **Chat**, send a message, and confirm that you receive a model reply.

HTTP works without a domain, certificate, or reverse proxy, but has no transport encryption. Use a trusted network; protect remote access appropriately. Detailed network setup and connection recovery are in [Getting Started](docs/manual/en/getting-started.md).

## Safety and privacy

- **Your deployment, not offline AI.** The configured external model provider receives the prompts, attachments, and context required for the task. Self-hosting does not keep model requests on your machine.
- **Protect local data.** Conversations, profiles, memory, workspace files, task state, and diagnostic traces are stored locally without encryption at rest. Configuration and signing material are sensitive too; protect the instance directory and backups.
- **Keep credentials separated.** Model keys stay in protected server configuration and memory. The app authenticates with the AccessKey and persists the server address and Session Token.
- **Tool boundaries.** The model has no shell. File access is workspace-scoped, and controlled actions require human approval. Network access defaults to public HTTP(S) with SSRF protections. External content is treated as untrusted data.
- **Know the phone's limits.** Foreground reconnection is not always-on background delivery. Voice input/transcription and lock-screen push notifications are not implemented.

## Development and API

Pi Muse is a single-process modular server built with TypeScript, Hono, and the pi SDK. pi manages assistant execution and session history; Pi Muse adds personal-assistant capabilities, storage, approval boundaries, scheduling, and a public API.

HTTP handles management and requests. Chat uses an **AG-UI SSE execution stream**; the separate **`/api/events` notification stream** carries shared status and invalidation events. Current HTTP/SSE contracts live in `src/http/contracts/` and generate the running instance's `/docs` and `/openapi.json`—use these to build other clients rather than guessing from screenshots.

- [User manual](docs/manual/en/index.md) — installation and daily use ([Instructions & prompts](docs/manual/en/instructions.md), [Agenda, to-dos, and reminders](docs/manual/en/agenda.md)) · [Health](docs/manual/en/health.md)
- [Development](docs/development.md) · [Architecture](docs/architecture.md) · [Feature module development guide](docs/capability-development.md) · [API development](docs/api-development.md) · [Client integration](docs/client-integration-guide.md) · [Client notes](docs/client-notes.md)
- [Scheduled task development](docs/scheduled-task-development.md) · [User notification development](docs/notification-development.md)
- [Flutter Android repository](https://github.com/yaotutu/pi-muse-flutter) · [Server development rules](AGENTS.md)

## Acknowledgements

- [pi](https://github.com/earendil-works/pi) — assistant execution and session management
- [nanobot](https://github.com/HKUDS/nanobot) — personal-assistant design reference
- Muse — interface and interaction design reference
