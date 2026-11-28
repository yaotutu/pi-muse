# Quick Start Guide

This guide explains how to configure and start the Pi Muse server from scratch, connect the Android mobile client, send a message, and receive a reply. For the authoritative description of every configuration field, see [Configuration](configuration.md). For daily agents, attachments, workspace files, and approvals, see [Conversations and agents](conversations-and-agents.md) and [Attachments, files, and approvals](files-and-approvals.md).

This manual was checked against the current repository source; source capabilities do not automatically equal those of a released package. When using a release build, follow its actual UI and release notes.

## Prerequisites {#prerequisites}

- **Node.js**: `>= 24.18.0`
- **pnpm**: `12.10.1`
- **Large model service**: a usable `baseUrl`, model `id`, and provider `apiKey` compatible with Pi Muse's current pi `openai-completions` adapter. An OpenAI-compatible label does not guarantee support for every model or feature; see [Configuration](configuration.md). Image understanding also requires the configured model itself to accept images.
- **Mobile client**: a standalone Flutter Android client (repository `pi-muse-flutter`, package ID `com.pimuse.pi_muse_flutter`). Only Android packages are published; there is no iOS build. The mobile steps in this manual were verified by source inspection, not as a test of a released APK.

## Install and Configure {#install-and-configure}

1. On the host that will run the server, clone the repository and install dependencies:

   ```sh
   git clone https://github.com/yaotutu/pi-muse.git
   cd pi-muse
   pnpm install
   ```

2. Initialize the configuration file. If `.pi-muse/config.json` already exists, edit it directly instead of overwriting it:

   ```sh
   mkdir -p .pi-muse
   cp -n config.example.json .pi-muse/config.json
   chmod 600 .pi-muse/config.json
   ```

3. Edit `.pi-muse/config.json` and replace the example server address, model, and keys with your own. Use a sufficiently long random value for `server.accessKey`; do not reuse the example:

   ```json
   {
     "schemaVersion": 1,
     "server": {
       "host": "0.0.0.0",
       "port": 12330,
       "accessKey": "your-secure-access-key"
     },
     "model": {
       "baseUrl": "https://your-provider.example/v1",
       "id": "your-model-id",
       "apiKey": "your-model-api-key"
     }
   }
   ```

### Important Configuration Distinctions {#important-configuration-distinctions}

- **Never confuse `model.apiKey` with `server.accessKey`**:
  - `model.apiKey` is the API credential for the external large model provider and is used only by the server.
  - `server.accessKey` is the Pi Muse server access key. The mobile client and Web workspace exchange it for a session Token.
- **`model.baseUrl`** is the API root address, such as `https://api.openai.com/v1`; do not append the complete `/chat/completions` path.
- **`server.host`** defaults to `0.0.0.0` and listens on every network interface for convenient LAN access. Set `127.0.0.1` for same-computer access only.
- For tool and runtime fields, see [Configuration](configuration.md).

## Start the Service {#start-service}

Development debug mode:

```sh
pnpm dev
```

This runs the source in watch mode and listens on port `12330` on every interface by default. From the server machine, visit `http://127.0.0.1:12330`.

Production build and run:

```sh
pnpm build
pnpm start
```

`pnpm start` runs the compiled API service and does not automatically host the developer Web workspace. For that workspace, see [Development](development.md).

The server also handles periodic reminder scanning, Dream memory consolidation, and webpage monitoring. Deploy it on an always-on host and use a process manager such as tmux, pm2, or systemd as appropriate.

Restarting the service does not rerun expired one-off reminders, and failed jobs do not automatically call the model or tools again. Disconnecting a chat stream (such as switching to the background or closing the app) does not cancel the active run—the server continues running in the background and saves the result; only explicit Stop, timeout, session reset/delete, or server shutdown cancels it, and tool operations that already completed are not rolled back.

## Connect the Mobile Client {#connect-mobile-client}

1. Install the client. Download the package that matches your device architecture from [Flutter Releases](https://github.com/yaotutu/pi-muse-flutter/releases):
   - For a first install, or when you are unsure of the device architecture, download the universal `app-release.apk`.
   - When the release provides split packages, pick `arm64-v8a`, `armeabi-v7a`, or `x86_64` for your device.
   - Later installs must use the same package ID and signing certificate. If a development debug build is installed, uninstall it first (uninstalling clears the client's local data).
   - Only Android release packages are published; there is no iOS build.
2. Confirm the phone can reach the server:
   - The phone may connect directly over HTTP to a LAN or remote server. A domain, certificate, or HTTPS reverse proxy is not required.
   - Do not enter `localhost` or `127.0.0.1` on the phone. `localhost` refers to the phone itself, not the computer running the server.
   - On a LAN, enter the computer's actual address, such as `http://192.168.1.100:12330`, and allow inbound port `12330` through the computer firewall.
3. Open Pi Muse:
   - Before the first connection, the app shows a centered welcome sign-in screen. Enter the address and key there, then tap 「连接」 (Connect).
   - Once connected, open 「设置」 (Settings) from the bottom bar and pick 「服务器连接」 (Server connection). The same form is used to inspect or change the address and key, and its button reads 「保存并连接」 (Save & connect).
4. On the form, enter:
   - 「服务器地址」 (Server address): the server base address, without `/api`, `/docs`, or a trailing path slash.
   - 「访问密钥」 (Access key): the `server.accessKey` from the configuration file, not `model.apiKey`.
5. Tap 「连接」 or 「保存并连接」. The client first exchanges the current address and access key for a session Token and writes the local configuration only after that succeeds; on failure the previous connection configuration is kept and is not overwritten.
6. On failure, read the message on the form: 「访问密钥不正确，请核对后重试」 means the server rejected the key; 「连接未保存，请检查服务器地址和网络」 means the address format is invalid or the network is unreachable.

The client stores only the server address and the Token issued by the server; the access key is never written to disk. When you switch to a different server address and the device still has a running reply or an unsent draft, the app first asks 「更换服务器连接？」 (Change server connection?), explaining that saving the new connection stops the in-progress reply on this device and clears local session drafts. That action does not delete any record on the server.

## Send a message and receive a reply {#send-first-real-reply}

1. Tap 聊天 (Chat) in the bottom bar to enter the main chat. Open the top-left menu for the session drawer to create or switch conversations; the current session name is shown centered at the top.
2. Enter text and optionally tap 「添加附件」 (Add attachment) on the left of the composer to pick images or text files to send with that message.
3. Replies stream into the conversation. The model's ordinary `write` / `edit` calls on workspace files land directly on disk and are no longer gated by per-operation approval; only controlled operations (for example `skills.save`) suspend the run and wait for a full preview plus human approval.
4. While a reply is being generated, tap 「停止回复」 (Stop reply) in the composer. If the run started on this device, entering the next message or adding an attachment offers 「停止并发送」 (Stop and send); the client sends it only after confirming the stop and syncing history.
5. If the server did not save the message, the conversation shows 「服务器未保存这条消息，草稿已恢复」 and returns the text and attachments to the composer draft; if the draft slot is already taken, 「切换未发送草稿」 (Switch unsent drafts) recovers it. Do not resend blindly.

Tap 「会话详情」 (Session details) in the top right of the chat to open the execution records, approvals, and schedules panel for the current session; see [Conversations](conversations-and-agents.md). For attachment and security boundaries, see [Files and approvals](files-and-approvals.md).

## Network Security Boundaries {#network-security-boundaries}

- **LAN access**: when `server.host` is `0.0.0.0`, set a strong random `server.accessKey` to prevent unauthorized devices on the same LAN from making calls.
- **HTTP and remote access**: HTTP connections work, but the AccessKey, Token, and chat content are not encrypted in transit. Prefer trusted networks; HTTPS or secure virtual networking is optional protection, not a startup or connection prerequisite.
- **Instance data protection**: `.pi-muse/` contains the model API key, server access key, token signing key, and plaintext conversations and memory. Do not expose or upload the directory.

## Verify the Service {#verify-service}

After the service starts, check these endpoints from the server machine:

- **Health check**: `http://127.0.0.1:12330/api/health`, which returns service status and whether model configuration is ready.
- **API documentation**: `http://127.0.0.1:12330/docs`, generated by the running instance.
- **OpenAPI specification**: `http://127.0.0.1:12330/openapi.json`.

A passing health check does not mean model requests work. Send a message from the phone and receive a reply from the external model to confirm that installation, connection, and model configuration work together.
