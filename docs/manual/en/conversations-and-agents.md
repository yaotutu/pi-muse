# Conversations and sessions

Pi Muse has one assistant and multiple chat sessions. The client opens the chat screen on cold start, and you can create or switch sessions at any time. Each session continues from its own history.

## Prerequisites {#prerequisites}

Follow [Getting started](getting-started.md#connect-mobile-client) and connect to a matching server version. Chat requires a configured external model.

## Session boundaries {#session-model}

The top app bar shows the current session name. Use its menu button to access the session list, 「新建会话」 (New session), and 「工作区文件」 (Workspace files). In narrow windows the list opens in a drawer. In wider windows with room for two panes the session list is collapsible. The drawer also provides 「设置」 (Settings). Switching sessions or opening Settings keeps each session's draft and running reply.

The server retains multiple topic sessions: each session has its own chat history and active runs, while identity profile, assistant instructions, skill switches, long-term memory, and the workspace are instance-global and shared by every session. Memory is retrieved on demand rather than loaded in full each turn.

Tap 「会话详情」 (Session details, `...`) in the top right of the chat to open the details panel for the current session. It has three tabs:

- **执行记录** (Execution records): a continuous timeline of every execution step in the current session with sanitized summaries. Plain text answers are not recorded here.
- **审批** (Approvals): pending confirmations in one place (default 24-hour approval window; approving resumes the original task in place) together with past decisions, which show both the decision and the execution receipt.
- **定时任务** (Schedules): scheduled jobs that belong to the current session.

Use Back to return to the conversation; the draft and any in-progress reply are kept. While a run is active, a compact single-line bar above the composer shows only the latest active action and clears automatically when the reply completes normally; tapping it also opens 「会话详情」.

## Local history and background synchronization {#local-history-and-sync}

The client does not keep a local copy of the chat history: the device stores only appearance preferences, the server address, and the Token issued by the server. Chat history and run state come from the server; on reopening the app, the client fetches history first and then reattaches the live stream.

Disconnecting the chat stream (backgrounding the app, closing it, or losing the network) does not cancel the run the server is executing. Returning to the foreground or reopening the app automatically resumes progress or shows the saved result; manual 「立即同步」 (Sync now) appears only when offline reconciliation fails.

The client never queues offline messages for automatic sending: sending, message feedback, and approvals all require a connection and their respective state checks. When the result is unknown, read the authoritative server state instead of resending.

## Send and stop conversations {#send-and-stop-conversations}

Enter text directly in the chat, or attach images/text with that message as explained in [Attachments](files-and-approvals.md#send-attachments). Responses stream; tool and approval views show actual execution facts.

Each session has at most one active run. Stop targets that run, not later turns. Explicit Stop, timeout, session deletion, or server shutdown cancels the run and child calls and revokes pending approvals; completed side effects are not rolled back. Backgrounding the client, terminating the app, or dropping the network only detaches the current stream subscription—the server finishes the run in the background and persists the result, and returning to the foreground automatically resumes progress or shows the reply. Disconnecting the notification stream does not stop chat either.

While a reply is being generated, the composer shows 「停止回复」 (Stop reply). If the run was started on this device, entering the next message or adding an attachment offers 「停止并发送」 (Stop and send). The client sends the next message only after confirming the stop and syncing history. If the run started on another device, you can still stop it without sending your local draft. If the stop cannot be confirmed, the next message stays in the composer. If the previous message was not saved either, 「切换未发送草稿」 (Switch unsent drafts) recovers both.

When sending or writing has an unknown outcome, synchronize authoritative history/state before acting again. When the server did not save a message, the client reports it and restores the text and attachments to the draft instead of resending automatically. Page changes do not automatically resend messages.

Tap an underlined Agenda or Health link in a chat reply to open a preview, then choose View details to open the record. Web addresses and Markdown web links in replies are displayed as plain text.

## Message feedback {#message-feedback}

Saved historical messages (user messages, assistant replies, and notifications) support like, dislike (mutually exclusive and toggleable), independent bookmarking (`saved`), comment management (1–4000 characters after trimming), and filtered feedback listing by `saved` or `reaction`. Generating messages and tool results do not accept feedback. The client offers like, dislike, and bookmark controls; comments are a server capability that the client does not yet expose.

Feedback binds the public session, internal pi session, and message id. Raw action events and indexed state views are persisted in `main.sqlite` separately from model conversation context; feedback does not change chat revision, and recording itself does not start a model run or preference training. Deleting a session clears its feedback, and old internal identities cannot receive feedback afterwards. Read back unknown writes instead of retrying automatically.

## Assistant instructions and skills {#session-rules-and-skills}

Assistant instructions, skill switches, identity profile, and long-term memory are server-global and shared by every session. The client currently has no assistant-instructions page and no skill-switch page: instructions are read and written through `GET`/`PUT /api/assistant/instructions`, and the skill catalog plus activation choices through `/api/assistant/skills`; see the running instance's `/docs` for fields and errors. After reading, replace the whole document and save; the last successful save takes effect on the next turn in every conversation. The single-file save limit is 20,000 characters, and an empty value clears the instructions. For large rules, split sub-files with top-of-file YAML Frontmatter `include:`; see [Instructions and prompts](instructions.md).

What the client can edit directly is a subagent's domain instructions: open a subagent under 「设置 → Subagent」 (Settings → Subagent) to review its built-in prompts and tool list, edit its `AGENTS.md`, save it, and opt in the MCP servers it may use. SMS domain preferences live in `subagents/sms/AGENTS.md` and likewise support top-of-file `include:`.

The assistant identity (name and tone) is read and written through `/api/identity`, and the SOUL/USER persona through `/api/profile`; Dream exposes only the global toggle and pending-proposal confirmation, and is likewise operated through the server interfaces.

If saving instructions or skills has an unknown outcome, read back the server settings before deciding whether to submit the retained draft.

Skill selections are bound to their source identity. See [Skill directories and default switches](configuration.md#skill-directories) for more. Background domains such as SMS retain their own domain instructions (`AGENTS.md`) and shared consolidated habits (`habits` plus an unconsolidated hot buffer).

## SMS {#background-services}

SMS runs as an independent specialized subagent without chat skills, chat history access, or global memory access. Edit its `AGENTS.md` under 「设置 → Subagent」 (Settings → Subagent), or ask the assistant in chat to route an update through the `sms` subagent. A domain file is an ordinary workspace write: it lands directly on disk but still keeps path boundaries, symlink refusal, and concurrent version checks.

### Sync new SMS messages {#sync-new-sms}

1. Open **设置 → 短信同步** (Settings → SMS sync), turn on **同步新短信** (Sync new SMS messages), and grant Android permission to receive SMS. The app sends only newly received messages after you turn sync on, including their text and sender, to the connected server. Plain HTTP is not encrypted. Verify the destination and use a secure connection before sending sensitive messages.
2. If permission was denied, open **打开应用设置** (Open app settings) and grant it under **Permissions → SMS**. If Android explicitly reports a restricted setting, tap **Allow restricted settings** in the App info menu before retrying.
3. Send a new SMS and look for **上次确认成功** (Last confirmed). The pending count can be zero after upload. The app encrypts pending messages on the device while offline and can resume when the network returns. Turning sync off or revoking permission pauses sync and keeps pending messages. Receipt is not guaranteed after the app is force-stopped.
4. SMS processing requires the server-side SMS subagent to be enabled. Turning sync on requests enablement, and receiving an upload also enables it. If delivery is uncertain, the app checks with the server first. Tap **立即同步** (Sync now) when the app reports that messages awaiting retry were not found, or when the server starts accepting messages again.

### Import SMS history {#import-sms-history}

1. On the same screen, open **历史短信导入** (SMS history), tap **导入历史短信** (Import SMS history), grant Android permission to read SMS, and confirm **开始上传** (Start upload). New-message sync can stay off.
2. Import covers sent and received SMS that Android makes readable, with no date cutoff. It excludes drafts, unsent or deleted messages, MMS, and RCS. Message text, senders or recipients, and timestamps are sent to the connected server. Check the scope and connection security before uploading.
3. Keep the screen open during import. Leaving the screen, putting the app in the background, or tapping **暂停导入** (Pause import) pauses it. Return and tap **继续导入** (Continue import). The app skips confirmed history on the same installation, but it cannot guarantee deduplication against realtime sync or other clients' uploads.
4. Upload only adds messages to the server archive queue; it does not start a model run. After archive processing, the server keeps the most recent 2,000 processed archive messages by default. A full import is not a backup. If import or processing has an unknown outcome, read back the authoritative records before retrying.

### Server processing and notifications {#sms-processing}

- SMS is a global pipeline, off by default and automatically enabled when SMS sync is turned on or SMS messages are uploaded, using a **Default-Silent baseline and four-tier precedence** (explicit `AGENTS.md` > unconsolidated notification feedback in the hot buffer > consolidated long-term `habits` > Default-Silent baseline; see [Instructions and prompts](instructions.md#sms-domains)). After daily realtime analysis, only `notify` results are appended as system notifications to `main` history without starting an extra main-chat model response, while silent or failed batches stay quiet; historical bulk imports use a separate archive queue that incrementally submits habit updates across batches and posts at most one `<= 1,200`-character Chinese briefing once drained. A message rejected by the upstream model's content safety review is automatically isolated on its own without failing the rest of the batch, and the archive briefing is still delivered while naturally noting how many messages were skipped. Notifications posted into the main chat window are directly visible to the main model so you can follow up naturally.

## Subagent {#subagent}

The server registers 5 statically self-contained specialized subagents (`sms`, `browser`, `agenda`, `habits`, `dream`), all stateless across invocations (with an isolated in-memory session per run) and manageable via `GET /api/subagents`, `GET /api/subagents/:id`, `PATCH /api/subagents/:id` (unified enablement for both chat routing and background scheduling), and `GET/PUT /api/subagents/:id/mcp` (per-subagent MCP opt-in).

「设置 → Subagent」 (Settings → Subagent) lists every registered subagent, lets you toggle the unified enable switch directly on the list or the detail screen, inspect built-in prompts and tools, edit the domain instructions (`AGENTS.md`), and opt in MCP servers per subagent. The SMS subagent is off by default and automatically enables when you turn on SMS sync or upload SMS messages. The Agenda Assistant has a fixed tool set and does not support MCP bindings.

The main assistant routes specialized chat tasks via `subagent` in `single`/`parallel`/`chain` mode to chat-enabled subagents (`sms`, `browser`, `agenda`); the exclusive `browser` subagent and the `agenda` subagent, which does not allow concurrent runs, are rejected in `parallel` mode. Subagents create no sessions or directories, cannot recursively delegate or access `bash`, and cancel when the parent run stops. Editing a workspace rule is an ordinary workspace write: it lands directly on disk but keeps path boundaries and concurrent version checks, while controlled writes (for example `skills.save`) still require a separate human confirmation each time.

## Reset and delete sessions {#reset-and-delete-sessions}

### Rename a conversation {#rename-session}

Tap 「更多操作」 (More actions) next to a session in the side drawer and choose 「重命名」 (Rename). Renaming keeps the history and draft.

### Delete a conversation {#delete-session}

Scheduled jobs deliver results to their owning conversation. Tap 「更多操作」 (More actions) next to a session in the side drawer and choose 「删除」 (Delete); the confirmation lists the scheduled jobs associated with that session. You can choose 「一并删除定时任务」 (delete them too) or keep them and move them to the default session. Moving retains schedules and their run records. Old messages are removed with the conversation. If a job is still running in the conversation, wait for it to finish before moving its schedules. Deleting the active session returns you to the default session.

### Reset chat history {#reset-current-session}

Reset is a server capability: it cancels the current run and its approvals, clears chat history and feedback, and rotates the internal chat identity. The public session ID, shared settings, and jobs are retained. The client currently has no reset entry; call `POST /api/sessions/:sessionId/reset` when needed. If the result is unknown, read back session state before acting again.
