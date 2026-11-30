# Profile and settings

This page explains the client's settings entries, appearance, server connection, and Android app updates, plus the global content that stays on the server: assistant profile and assistant companions. Entry points and limits were checked against current client and server source; source capabilities do not automatically equal a released APK. Follow the UI in your installed release.

## Prerequisites {#prerequisites}

- Complete the first connection as described in [Quick Start](getting-started.md#connect-mobile-client). Before the app is connected it only shows the centered welcome sign-in screen, so the settings screen is unreachable; appearance, connection maintenance, MCP servers, subagents, SMS sync, and app updates all become available after connecting.
- Assistant and user profiles are stored on the server and shared by all sessions. Theme and palette preferences are stored only on this device.

Open Settings from the bottom bar in phone portrait or from the left navigation rail in wider windows. When space permits, as on a landscape tablet, the settings list and details appear side by side. In a single pane, tap an entry to open it and use Back to return to the list.

## Settings home {#settings-home}

Settings groups these entries under 「应用与连接」 (App and connection) and 「扩展与同步」 (Extensions and sync). If MCP servers or Subagent shows 「服务器连接已失效」 (Server connection expired), reconnect from 服务器连接 (Server connection) first.

| Entry | Content |
| --- | --- |
| 外观 (Appearance) | Theme mode and color palette; see [Appearance](#appearance) |
| 服务器连接 (Server connection) | Inspect or change the server address and access key; see [Server Connection](#server-connection) |
| MCP 服务 (MCP servers) | [Manage external MCP servers](#manage-mcp-servers) and their availability in chat |
| Subagent | [Inspect and manage specialized subagents](conversations-and-agents.md#subagent) |
| 短信同步 (SMS sync) | [Sync new SMS or import SMS history](conversations-and-agents.md#background-services), where supported by the device |
| 应用更新 (App updates) | [Check for and install Android updates](#android-updates) |

The client has no management page for assistant profile, long-term memory, Dream, or assistant companions; that content stays on the server, with entries described in [Assistant and User Profile](#assistant-and-user-profile) and [Assistant companions](#assistant-companions).

## Manage MCP servers {#manage-mcp-servers}

1. Open **设置 → MCP 服务** (Settings → MCP servers). Tap **新增** (Add) to configure a trusted server, or edit or reconnect an existing server. See [Standard MCP configuration](configuration.md#mcp-servers) for connection types and fields.
2. In a server's details, use **聊天可用** (Available in chat) to control whether the main chat can call its tools. This affects only that server’s availability in the main chat, without changing other servers’ settings or the global connection. Newly enabled servers are available to the main chat by default and off for subagents.
3. To opt in a chat-capable subagent, open its details under **设置 → Subagent** (Settings → Subagent) and select the server. Background-only subagents cannot attach external MCP servers.

Pi Muse does not ask for a second approval when executing MCP tools. Enable only servers you trust. The server returns the names of environment variables and custom HTTP headers, not their saved values. Disabling or deleting a server globally affects all chats and subagents using it.

If a save or other action times out or loses its connection, Android reads the current server configuration again. Check the list and public fields before deciding whether to retry. When replacing a connection, the app keeps the form open if it cannot verify protected values.

## Assistant and User Profile {#assistant-and-user-profile}

The client currently has no assistant profile page. The assistant name, tone, persona, and user profile stay on the server and are maintained through these interfaces:

| Content | Interface |
| --- | --- |
| Assistant name, tone, avatar identifier | `GET`/`POST /api/identity` |
| SOUL / USER persona and user profile | `GET`/`PUT /api/profile` |

Assistant and user profiles are global and shared by every session. A save takes effect from the next turn and does not rewrite existing history.

### Save Assistant Settings {#save-assistant-settings}

1. Submit the assistant settings with `POST /api/identity`. `name` must contain 1–80 characters after trimming whitespace; `tone` is one of `warm`, `concise`, or `thoughtful`; `avatar` is at most 40 characters; `showChatUpdates` is a boolean switch.
2. After a successful save, read `GET /api/identity` again to confirm the current values.

The name and tone are global and take effect from the next turn without rewriting existing history or changing the main chat identity. Assistant instructions and skills are shared across sessions as well; maintain them through the interfaces described in [Conversations](conversations-and-agents.md#session-rules-and-skills).

### Save SOUL and USER {#save-soul-and-user}

1. In `SOUL`, describe the personality and working style you want the assistant to have; in `USER`, describe the background and preferences you want the assistant to know.
2. Each text is limited to 20,000 characters and may be left empty. Both support top-of-file YAML Frontmatter `include:` references to split plain-text files inside the workspace (the read/write interfaces keep the raw text and expand references right before model injection; see [Instructions and prompts](instructions.md#frontmatter-include)). The two fields are submitted as one profile save; clearing one field and saving clears that section.

The SOUL/USER request saves the two texts in order, so in an extreme case one section may be saved while the other fails. If a save fails or its result is unknown, keep the draft, refresh and compare first, and only then save explicitly again.

Each profile text is governed by its own last successful save; drafts are not merged automatically and there is no version-conflict protection. SOUL/USER enters the global model context afterwards and is sent to the external model service configured on the server; do not put credentials or content you would not share with that service there. These custom instructions cannot widen tool permissions, access scope, or bypass file approval.

## Assistant companions {#assistant-companions}

An assistant companion is an appearance pack for the same assistant; it creates no new identity, session, or model tools. The client currently has no companion selection page and does not render companions. Packs are managed through the 「助手形象」 (Assistant companions) group in the running instance's `/docs`, which requires an authenticated Bearer Token.

### Prepare a pack on the server {#prepare-companion-pack}

Manage packs via the `/api/companions` endpoints, or prepare a pack under `DATA_DIR/assets/companions/<id>/` on the server. `<id>` uses 1–64 lowercase letters, numbers, underscores, or hyphens, and starts with a letter or a digit. Each pack needs eight PNGs: `idle.png`, `thinking.png`, `responding.png`, `working.png`, `waiting-approval.png`, `success.png`, `error.png`, and `stopped.png`. Each is at most 768 KiB (786,432 bytes) and must have a PNG file header; directories and files must not be symlinks.

`manifest.json` is optional; when omitted, the display name is the directory ID and the description is empty. When you provide it, use this structure: the name is 1–80 characters after trimming whitespace, the description is optional and at most 200 characters, and no other fields are allowed.

```json
{ "schemaVersion": 1, "name": "My companion", "description": "A custom appearance" }
```

You can save metadata first and then upload the images one by one. A pack appears in the available list only when all eight state images are valid; missing images, a broken manifest, or broken images are listed as diagnostics and are neither deleted nor repaired automatically. When you find damage, keep the original and repair it manually instead of relying on an upload to overwrite the bad file. Changing image or metadata content changes the pack version read back. An explicit delete removes the whole pack and cannot be undone; if a write result is unknown, read it back and compare before acting, and do not resend automatically. See the running instance's `/docs` for the exact requests and error rules, and never put a Token in an image URL.

## Appearance {#appearance}

1. Open 「设置」 (Settings) and tap 「外观」 (Appearance).
2. Under 「主题模式」 (Theme mode), toggle 「跟随系统自动切换」 (Follow system automatically). It follows the system light/dark setting by default; turning it off lets you fix 「浅色」 (Light) or 「深色」 (Dark) manually.
3. Under 「配色」 (Color palette), choose 「跟随系统配色」 (Follow system colors) or a fixed palette such as 靛蓝 (Indigo), 森林绿 (Forest Green), 暖棕 (Warm Brown), or 紫色 (Violet). By default, the app uses the wallpaper theme on Android 12 and later when the device provides dynamic color, with Indigo as the fallback. The change applies immediately and is saved for the next launch.

Appearance preferences are stored only on this device and are kept separate from the server connection, AccessKey, Token, and business data; changing servers or re-authenticating does not clear them.

## Server Connection {#server-connection}

See [Quick Start](getting-started.md#connect-mobile-client) for the first address, key, and connection steps. Afterwards you can maintain them as follows:

1. Open 「设置」 (Settings) and tap 「服务器连接」 (Server connection).
2. Change 「服务器地址」 (Server address) or 「访问密钥」 (Access key) and tap 「保存并连接」 (Save & connect). The client first exchanges the current input for a session Token and writes the local configuration only after that succeeds; there is no separate test step, and a failed verification does not overwrite the existing connection.
3. To re-authenticate against the same address, enter a new access key and save; the client verifies with the new key and does not reuse the old login state.
4. When you change servers and the device still has a running reply or an unsent draft, the app first asks 「更换服务器连接？」 (Change server connection?), explaining that saving the new connection stops the in-progress reply on this device and clears local session drafts; that action does not delete any data on the remote server.

The client stores only the server address and the long-lived Token issued by the server; it never stores a plaintext AccessKey. The client currently has no sign-out or server logout button, and closing the connection page only clears the access key typed into that form. Tokens stay valid across server restarts; after the server changes or removes `server.accessKey`, old Tokens are rejected and the client asks you to authenticate again.

## Real Browser {#real-browser}

The real browser is a server capability, and the client currently has no built-in browser page. The web workspace uses an authenticated session to request a one-time `launchPath` from `POST /api/browser/viewer-ticket`, then opens `/browser/launch?ticket=...` without signing in (you can also open `/browser` directly) to view and operate the same GUI Chrome running on the server. The client does not configure a separate desktop address or password, nor inject an API Token into the URL; the page supports mobile/desktop viewport switching, touch scrolling, and native Chinese input. Closing the viewer does not close the server's Chrome; when a login or verification code requires human takeover, finish it and click 「我已完成」 (I'm done) to continue.

See the [Real Browser Guide](browser.md) for deployment and control details.

## Android App Updates {#android-updates}

1. Open 「设置」 (Settings) and tap 「应用更新」 (App updates). The app checks once at startup while in the foreground, checks again as soon as it returns to the foreground, and then checks every hour while it stays in the foreground; backgrounding stops the timer. You can also check manually here.
2. When connected to a Pi Muse server, updates are fetched from the server's mirrored release channel (`GET /updates/android/latest`) to avoid client-side GitHub rate limits or proxy blocks; when disconnected, the client falls back to the official GitHub release. Either way, the client picks the split package matching the device CPU architecture (such as `app-arm64-v8a-release.apk`) and falls back to the universal `app-release.apk` when the split package is missing or the architecture is unknown, then strictly verifies the file size, SHA-256, package ID, version number, and the release signing certificate.
3. Once a newer version is found, the app shows the current and target versions and starts downloading. The download can be cancelled and retried, the app stays usable during it, and it may consume mobile data.
4. After the download, the client opens the Android system installer. On a first install it may require system approval to let Pi Muse install unknown apps, and you still confirm the installation in the system UI; opening the installer does not mean the upgrade finished.

The current update path supports Android standalone packages only. Non-Android package environments report that APK updates are unsupported, and an unreadable installed version prompts you to handle the official APK manually. If you cancel the installation and the system still keeps the cached package, tap 「继续安装」 (Continue installation); if the cache was cleared, download it again.

## Troubleshooting {#troubleshooting}

| Symptom | Check and action |
| --- | --- |
| The profile page shows a last-read value or an unknown save result | Read the server values again through `/api/identity` and `/api/profile`; after confirming, save explicitly again. Nothing is retried automatically. |
| The appearance changed but was reported as not saved | Local storage failed temporarily; pick the theme again to retry the save; the current UI is unaffected. |
| The server status asks you to re-authenticate | Open 「服务器连接」 (Server connection), enter the current AccessKey, and tap 「保存并连接」; it takes effect after verification succeeds. |
| The app update check fails | When connected, confirm the server can reach GitHub and that `POST /updates/android/refresh` has completed; when disconnected, connect to the server first or copy the official Releases address to download manually. |
