# Real Browser Guide {#browser}

Pi Muse runs a **full, headed Google Chrome** shared across mobile clients, desktop browsers, and agent tools with persistent login state.

## Attach Mode (the Only Runtime Mode) {#attach-mode}

The server **never launches the browser process**; it attaches via CDP to a real Chrome started the ordinary way: the browser itself carries no automation injection flags (no `--enable-automation`, no Playwright-injected arguments), so its launch fingerprint matches an everyday Chrome and avoids risk-control false positives on sites like Google. Setup:

1. **Start Chrome**: run `scripts/attach-browser-chrome.sh` (see "Launcher Script" below), or start any Chrome yourself with `--remote-debugging-port=9222 --user-data-dir=<dir>` (attaching to your own daily Chrome also works and reuses its login state, at the cost of the assistant seeing everything in that profile).
2. **Configure the server**: set `tools.browser.cdpUrl` in `config.json` to a credential-free `http(s)://` or `ws(s)://` CDP endpoint (e.g. `http://127.0.0.1:9222`).
3. **Lazy attach and self-healing**: the server connects on the first tab/frame/agent-tool call. When Chrome is closed, crashes, or restarts for an update, state is cleaned up and the error "cannot attach to browser" is reported; once Chrome is back, the **next operation re-attaches automatically** — no server restart needed. Without `cdpUrl` or with Chrome down, browser tools and `/browser` endpoints return `BROWSER_UNAVAILABLE` (HTTP 503).

## Launcher Script {#attach-script}

`scripts/attach-browser-chrome.sh` starts the system Chrome from a plain command line and waits for the debug endpoint; it is idempotent (reuses an existing endpoint):

```sh
scripts/attach-browser-chrome.sh [profile dir]
```

- `PI_MUSE_CDP_PORT`: debug port, default `9222`;
- `PI_MUSE_BROWSER_PROFILE`: profile directory, default `./.pi-muse/runtime/browser/profile` (i.e. `DATA_DIR/runtime/browser/profile/`, where persistent login state lives);
- `PI_MUSE_CHROME`: Chrome executable (auto-detected per platform: macOS system Chrome / Linux `google-chrome-stable`);
- `PI_MUSE_BROWSER_WINDOW_SIZE`: window size, default `1440x900`.

On a desktop-less Linux server, prepare an X server first (the Docker mode handles this in its entrypoint).

## Docker on Headless Linux Servers {#docker}

Build and run the slim single container via `Dockerfile` and `compose.browser.yaml` (`Xvfb + google-chrome-stable + Node` only — no X11 forwarding, VNC, or noVNC required). Exposes only port `12330`. The container entrypoint automatically starts Xvfb, launches Chrome from a plain command line (debug port default `9222`, tunable via `BROWSER_CDP_PORT`), injects `tools.browser.cdpUrl` into the config when missing, starts Node, and verifies the attach path.

## Viewer Page `/browser` {#viewer}

In the updated Flutter app, tap the browser control button at the top of Chat to view and control the shared browser inside Pi Muse. When the assistant requests a handoff, Chat shows the reason and an Open viewer action. Tap Done in the viewer, then tap Back to Chat. Use the viewer in a desktop browser to upload local files or save downloads.

The single viewer page `/browser` is for temporarily taking over the Chrome session used by the agent. Phones and desktops use the same URL; the workbench’s Browser view remains available.

- **Authentication**:
  - Clients holding a Bearer token can call `POST /api/browser/viewer-ticket` for a single-use `launchPath` valid for 10 minutes and open `/browser/launch?ticket=...` on the same origin. The server sets a scoped `HttpOnly; SameSite=Strict` session cookie (valid only for `/api/browser/*`, excluding `viewer-ticket`) and redirects (`303`) to `/browser`. When `tools.browser.viewerTicket` is configured, `/browser/launch?ticket=<configured value>` additionally serves as a reusable, never-expiring fixed launch link for bookmarks and multi-device setups (it is a LAN-convenience credential — do not share it publicly).
  - Visiting `/browser` directly performs a silent empty-key session boot when `server.accessKey` is unset, or prompts for the AccessKey via `POST /api/session` (immediately stripping any `?accessKey` or `?key` query parameter from the URL).
- **HTTP & HTTPS Agnostic**: Uses relative REST URLs and same-origin `ws://` / `wss://` matching the current page origin (HTTPS reverse proxies only need to forward WebSocket upgrades on `/ws/browser`).
- **Handoff**: the top banner shows what the agent needs. The browser switches to the requested tab before notifying the user. At the bottom, tap 「输入」 (Input) after focusing a remote field, then send the text. Close the keyboard and tap 「我已完成」 (I’m done) to hand control back. Navigation, tabs, files and drag mode are under 「更多」 (More).
- **Touch & Input**: single-finger tap dispatches a click with visual ripple feedback; default scroll mode translates swipes into page wheel events, while toggling drag mode enables pointer dragging; two-finger pinch zooms the picture `1x–4x` **within the page** (it never changes the shared viewport). Right-clicks are forwarded to the shared browser: pages with their own **custom context menus** show them normally, while the browser's native context menu is suppressed server-side (CDP screencast captures page content only — a native menu would be invisible and swallow subsequent input), so right-clicking a plain page shows no visible reaction, which is expected. The input bar supports system Chinese/English IME composition and sends text over WebSocket `insert_text` — even over plain HTTP LAN connections.
- **The Viewport Is Global, Read-Only in the Page**: the viewport (desktop `1280×800` by default) is held by the server and **shared by every connected client, the `web/` workbench, and the agent tools**; the viewer page only displays it and offers no toggle/fit controls. To use another viewport (e.g., a phone ratio), have the agent or automation set it via `PUT /api/browser/viewport` or a WS `viewport` message (clamped to 320–2560) — every client updates in sync, so the picture on a phone always matches what the assistant actually operates on.
- **Tabs, Files, and Human Handoff**:
  - The tab list is available under 「更多」 (More) with new/switch/close. WebSocket `files` pushes keep upload choosers (`input[type=file]`) and downloads (`DATA_DIR/runtime/browser/downloads/`) synchronized in real time.
  - When encountering login, QR codes, 2FA, or CAPTCHAs, the assistant calls `request_handoff`, notifying clients via `/api/events` (`browser_updated`) and `/ws/browser`. After completing the step in the viewer page, tap "我已完成" (`DELETE /api/browser/handoff`) so the assistant can proceed.

## Agent Tools & Security Boundaries {#agent-and-security}

- **Unified `browser` Tool**: Supports `status`, `tabs` (`list`/`new`/`close`/`activate`), `navigate`, `back`/`forward`/`reload`, `snapshot` (ARIA tree + element `ref`s), `screenshot` (JPEG image block for visual reasoning), `act` (1–20 steps including `click`/`type`/`press`/`scroll`/`hover`/`select`), `wait`, and `request_handoff`.
  - The agent can call `navigate_and_snapshot` to navigate, wait and capture a snapshot in one operation, and `close_tabs` to close explicit tab IDs in a batch. The batch skips tabs awaiting handoff.
- **Built-in `browser` Subagent**: Its built-in prompt lives in `src/modules/browser/agent/prompts/subagent.md`. Use `single` or `chain` delegation. The `parallel` mode rejects this subagent so that a single subagent controls the shared browser.
- **Safety Boundaries**: Never exposes arbitrary JS `evaluate`, cookies, localStorage, or passwords to the model; blocks loopback and private-network targets unless `tools.browser.allowPrivateTargets: true` is configured; treats external page text and screenshots as untrusted data.

Related pages:

- [Configuration](configuration.md#real-browser)
- [Profile and settings](profile-and-settings.md#real-browser)
- [Troubleshooting](troubleshooting.md#browser-cannot-open)
