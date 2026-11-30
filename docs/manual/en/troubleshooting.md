# FAQ

This page starts from visible symptoms and low-risk checks. When the result of a write is unknown, verify the server state first instead of automatically resending. For the initial connection, see [Quick Start](getting-started.md); for daily-operation guides, see the [manual home](index.md).

## The Phone Cannot Connect to the Server {#phone-cannot-connect-to-server}

1. Visit `/api/health` from the server machine. If it fails, check the process and port first.
2. Verify that the phone's「服务器连接」address is the server base address, without `/api` or `/docs`.
3. On a LAN, enter the computer's actual IP and allow inbound port `12330` through its firewall.
4. When the connection drops, the chat page shows「当前未连上服务器，点此立即同步」; tap it to re-synchronize history and run state.

`localhost` on the phone refers to the phone itself and cannot reach a service on the computer.

## AccessKey Rejected {#access-key-rejected}

The client's「访问密钥」must contain `server.accessKey`, not `model.apiKey`. Check the configuration file actually read by that server. Changing or removing the AccessKey invalidates old Tokens, so the client must reauthenticate at the same address.

Never paste any key into public logs, screenshots, or issue reports.

## Connection Verification Failed {#test-passed-but-not-saved}

The client has no separate test step: tapping「连接」(Connect) or「保存并连接」(Save & connect) first exchanges the current address and key for a session Token and writes the local configuration only after that succeeds. A failed verification leaves the old connection unchanged.

- 「访问密钥不正确，请核对后重试」means the server rejected the key; check `server.accessKey`.
- 「连接未保存，请检查服务器地址和网络」means the address format is invalid or the network is unreachable; confirm the address carries no `/api`, `/docs`, or trailing slash, and that the phone can reach it.

Changing the server address requires confirming the cleanup impact; local business cache and old credentials are cleared only after successful verification and save, and remote data is not deleted.

## No Model Reply {#no-model-reply}

Check that `model.baseUrl`, `model.id`, and `model.apiKey` all belong to the same usable model service, then review the server's controlled error. A failed model request is not retried automatically. If the previous turn may have performed a write or another tool operation, verify its actual result before sending again.

If the chat page shows 「当前未连上服务器，点此立即同步」 (Disconnected from the server. Tap to sync now), tap it to restore server history and run status. Do not judge success solely from the last streaming frame.

## Stop or Disconnect State Is Unknown {#stop-or-disconnect-state-unknown}

Stopping cancels the current chat run and unresolved approvals, but completed tool operations are not rolled back. Dropping the network or switching to the background does not cancel an in-flight server run; when you return to the foreground or reconnect, the client automatically reconciles status and reattaches the live stream or refreshes history.

If automatic synchronization fails because the device stayed offline, tap 「立即同步」 and wait for history and status synchronization before sending again. 「核对重置结果」 appears only when a reset is awaiting confirmation; do not treat it as the ordinary synchronization entry point. If the state remains unclear, see [Conversations and sessions](conversations-and-agents.md#send-and-stop-conversations). For possible file writes, read the target file first.

## Attachment Rejected {#attachment-rejected}

Common causes are more than 4 attachments, total size over 8 MiB, text attachments over 100,000 bytes combined, an empty file, image bytes that do not match the declared type, or text that is not valid UTF-8. The system picker can read only local files returned by the picker.

For complete type and size limits, see [Attachments, files, and approvals](files-and-approvals.md#send-attachments). A rejected attachment is not added to the draft; fix the file and select it again rather than resending the whole conversation.

## File Modification Did Not Take Effect {#file-modification-did-not-take-effect}

The model's ordinary `write` and `edit` on workspace files land directly on disk, without per-operation approval; path boundaries, symlink refusal, and concurrent version protection still apply. A controlled write such as `skills.save` does require approval: rejection, expiry, a file change while waiting, run cancellation, unread approval details, or execution failure can prevent that commit, and approval alone does not guarantee execution success. Check the complete preview and execution receipt under「会话详情 → 审批」.

The client has no manual workspace edit screen; manual writes go through the server interfaces and are confirmed by showing the complete content first. If the result is unknown, read and verify it as described in [Attachments, files, and approvals](files-and-approvals.md#approve-model-file-writes); do not automatically resend the write.

## Reset or Delete Result Is Unknown {#reset-or-delete-result-unknown}

Reset and delete are destructive requests. A network error does not prove that the server did not execute them. The client keeps an unconfirmed notice and does not retry automatically. Refresh the session list and check the new session ID or whether the session disappeared before continuing.

Reset clears chat history and feedback and cancels unresolved approvals. Deleting a session permanently removes its history and feedback and either deletes or moves its scheduled jobs as you choose, while shared workspace files, instructions, and skill switches are retained. For the complete impact, see [Conversations and sessions](conversations-and-agents.md#reset-and-delete-sessions).

## Scheduled Tasks Are Missing {#missing-scheduled-tasks}

Check the current session and the page's agent and status filters, then refresh the list. A failed read of an old list does not mean its items were deleted. An assistant promising to create an item is not proof of success; verify the list and details read back from the server. See [Scheduled tasks](scheduled-tasks.md) for creation and controls. Check an unknown result before creating duplicates.

## Memory or Dream Did Not Change as Expected {#memory-or-dream-not-updated}

First distinguish long-term memory, assistant and user profiles, and Dream pending suggestions; they are not the same content. Check save status, consolidation settings, and pending-item decisions rather than clearing history as a general repair. For entry points and scope, see [Memory and Dream](memory-and-dream.md) and [Profile and settings](profile-and-settings.md). The client has no memory or Dream page; use the `/api/memories` and `/api/dream` endpoints.

## The Real Browser Cannot Open {#browser-cannot-open}

Open the single viewer page `/browser` directly (phones: use landscape) or launch `/browser/launch?ticket=...` via `POST /api/browser/viewer-ticket`—no separate VNC port is used. The browser runs in attach mode: a `BROWSER_UNAVAILABLE` (503) response means `tools.browser.cdpUrl` is unset or the target Chrome is not running—start it with `scripts/attach-browser-chrome.sh` and retry; after a Chrome restart the next operation re-attaches automatically, no server restart needed. If behind an HTTPS reverse proxy, ensure `/ws/browser` forwards WebSocket Upgrade headers (see [Real Browser Guide](browser.md)).

## App Update Check or Installation Failed {#app-update-failed}

Check that the Android environment supports installing updates, and review the network, download, or installation notice shown in the app. A GitHub failure does not imply a Pi Muse backend failure; do not clear server data to fix it. For built-in updates and manual downloads from official Releases, see [Profile and settings](profile-and-settings.md). Do not uninstall the app first just to retry an update, as that can remove local connection information.
