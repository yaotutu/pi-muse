# Attachments, files, and approvals

This page distinguishes three easily confused concepts: attachments sent with a message, persistent workspace files on the server, and human approval for controlled writes. Entry points and limits were checked against current source; source does not automatically equal a released APK. Follow the UI in your installed release.

## Prerequisites {#prerequisites}

- The phone is connected to the real server as described in [Quick Start](getting-started.md#connect-mobile-client).
- Attachment selection depends on the Android system file picker. The client does not support selecting attachments in the Web preview.
- Open workspace files from the top-left menu of the chat. When an approval is pending, an actionable approval card appears directly inside the active chat stream, and you can also review all approvals from the 「会话详情 → 审批」 (Session details → Approvals) tab.

## What Belongs Where {#what-belongs-where}

| Concept | Entry point | Ownership and use | Key boundary |
| --- | --- | --- | --- |
| Message attachment | 「添加附件」 (Add attachment) to the left of the composer | Enters this session's chat history with the user message and is supplied to the model as untrusted data | Not a workspace file and has no readable or writable relative path; it does not automatically become a persistent file |
| Workspace file | Chat top-left menu → 「工作区文件」 (Workspace files) | Shared server files in the single flat `DATA_DIR/workspace/` used by all sessions; the client offers browsing and previews | The client is read-only: no create, edit, download, or delete; model access is constrained by workspace boundaries |
| Controlled write approval | Session details 「审批」 (Approvals) | Temporary authorization for a write that needs human confirmation (for example `skills.save`) | Each operation is approved separately; approval covers one bound version and does not guarantee execution success |

The model's ordinary `write` create/overwrite and `edit` exact edit on workspace files land directly on disk and are no longer gated by per-operation approval; boundary checks (traversal, symlinks, concurrent version protection) still apply. Ordinary file tools access only DATA_DIR/workspace/. Absolute paths, parent traversal and symlinks are refused; bash is never available.

## Send Attachments {#send-attachments}

1. On the chat page, confirm the current session and that no reply is running and no submission is awaiting confirmation.
2. Tap 「添加附件」 (Add attachment) to the left of the composer and select one or more local files in the Android system picker. Cancelling the picker does not modify existing drafts.
3. After returning to Pi Muse, attachments appear above the composer. Tap an item to remove it, then send it with the text or on its own. An attachment-only message is still processed through a model request.

After a successful send, attachments are persisted with that message in the session's chat history and are sent to the configured external model service while that message is processed. The user message shows each attachment's name, size, and type. Images can be tapped for preview; text attachments show metadata only. Attachment content is marked as untrusted data, but this does not guarantee that the model is unaffected by that content. Before sending, do not include credentials or content you do not want to provide to that model service; after sending, continue to review model output and controlled-write approvals.

Limits:

- At most 4 attachments per message.
- All attachments together are limited to 8,388,608 bytes; each image attachment is also limited to that size.
- Text attachments together are limited to 100,000 bytes. Each must be non-empty, contain no NUL bytes, and be valid UTF-8. Image bytes must match a declared PNG, JPEG, GIF, or WebP type.
- A file name is at most 200 characters and cannot contain path separators or control characters.
- Common supported UTF-8 text or source formats include `txt`, Markdown, CSV, JSON, XML, YAML, JavaScript, TypeScript, Python, Go, Rust, Java, Kotlin, C/C++, C#, PHP, SQL, shell, CSS, HTML, and SVG. Images support only PNG, JPEG, GIF, or WebP. PDF, Word, Excel, and other binary documents cannot be parsed directly; convert them to a supported format and select them again. Other unsupported binary files are rejected.
- Message text is limited to 32,000 characters. Whether images are used for visual understanding depends on the configured model. Do not expect reliable image descriptions if it does not support image input.
- If the server did not save the message, the app shows 「服务器未保存这条消息，草稿已恢复」 and restores the original files and text to that conversation's draft; if the draft slot is taken, 「切换未发送草稿」 (Switch unsent drafts) recovers them.

## Browse Workspace Files {#manage-workspace-files}

1. Open 「工作区文件」 (Workspace files) from the top-left menu of the chat. This is a secondary page without a bottom bar that shows the shared workspace of the connected server; every conversation opens the same directory.
2. Tap a folder to open it, tap 「刷新目录」 (Refresh directory) to update the list, and use Back to return to the parent.
3. Text files are shown as selectable source. Markdown, HTML, and SVG all open as untrusted text and are neither rendered nor executed.
4. PNG, JPEG, GIF, and WebP can be zoomed; other binary files show their name and size. The server reads files up to 8 MiB.

The client currently provides browsing and previews only; it has no create, edit, save, download-to-device, or delete action. Those operations remain on the server interfaces: `POST /api/workspace/files/text` creates a manual text file, `PUT /api/workspace/files/text` saves one, and `DELETE /api/workspace/files` deletes a regular workspace file. See the running instance's `/docs` for fields and errors.

The server's hard limits for manual writes:

- Content is limited to 100,000 UTF-8 bytes and must contain no NUL bytes and be valid Unicode.
- Each path segment may contain only ASCII letters, numbers, `.`, `-`, and `_`, separated by `/`. Missing parent directories are created when saving.
- Creating an existing file returns 409 and never overwrites it; saving a missing file returns 404 and never creates it. Directories cannot be deleted.
- Before a manual write, the complete new content or the complete before/after pair must be shown to the user and explicitly confirmed. That confirmation only expresses "shown and confirmed"; it creates no preview token, version protocol, or server approval record.
- A manual save takes effect as the last successful save, with no version-conflict protection and no automatic retry. After a manual save, old pending model approvals whose base version changed can no longer overwrite that file.

### Download to Device {#download-to-device}

The client has no download-to-device action for workspace files, so this section only gives the available alternative.

`GET /api/workspace/files/content` on the server returns the complete content as read at that moment, up to 8 MiB; when you save that content to a device with another tool, it is a copy of what was read, not a later server-side version. If the target directory already contains a file with the same name, verify and move or rename the old file in the system file manager first to avoid overwriting it.

### Save or Delete {#save-or-delete-files}

The client has no screen for manually saving or deleting workspace files; the same boundaries apply when you use the server interfaces above:

1. Before saving, show the complete new content or the complete before/after pair and obtain an explicit confirmation.
2. Creating an existing file fails without overwriting it; editing a missing file also fails and does not create it.
3. Manual saves do not create model approval records; their safety confirmation is the step where the complete content is shown.
4. If the result is unknown, read the file again and compare its actual content before deciding whether to retry; nothing is resent automatically.

::: danger Irreversible deletion
Deleting a regular workspace file immediately removes it and cannot be recovered from the app. Check the path before confirming; workspace files are shared by all sessions.
:::

## Approve Controlled Writes {#approve-model-file-writes}

The model's ordinary `write` create or complete overwrite of a text file, and its `edit` that replaces one uniquely matched section of existing text, land directly on disk and are no longer gated by per-operation approval; traversal, symlink, concurrent version protection, and managed-document length limits still apply. Controlled writes such as the skill library's `skills.save` still require per-file approval; see [skill maintenance in Configuration](configuration.md#skill-directories) for creating, editing, enabling, and reading skills. Model file reads do not require approval, and ordinary model replies do not have a generic human-approval gate. The following steps describe approval for controlled writes.

1. When the model requests a controlled write or another action requiring confirmation, an approval card appears directly in the current conversation (and the 「会话详情 → 审批」 tab also lists pending approvals).
2. Tap the pending item to view details. A decision is possible only after the complete preview is loaded; buttons remain unavailable while details are synchronizing. File approvals can be expanded inline into the 「修改前」 and 「修改后」 comparison, or opened full screen with 「查看全文」.
3. Check:
   - Scope: a skill file or another controlled resource.
   - Path and kind: create, overwrite, or exact edit.
   - The ends of both the "before" and "planned write" full text. Do not rely on the title or summary.
4. Tap 「拒绝」 (Deny) or the approve button (「批准修改」 for a file diff, 「批准」 for other confirmations).
5. In the second confirmation, review the warning and tap 「确认拒绝」 or 「确认批准」.
6. Return to the approval details and check the status and 「执行回执」 (execution receipt). Approved only means you authorized the operation; execution may still not commit because the file changed, authorization expired, the run was canceled, or writing failed.

The default validity is 24 hours, fixed when the approval is registered; client polling cannot extend it. Approval binds the complete content, path, and file version registered at that time. Rejection, expiry, run cancellation, or a file change while waiting prevents that modification from being committed. Approval does not authorize another file, later modification, or a new version of the same path.

If the execution receipt is `unknown`, or you are unsure after stopping or disconnecting whether a file was written, read the target file completely in the workspace files page and compare it with the approval preview. Do not immediately approve a new write or resend the request. Approval history keeps terminal records and execution receipts, but a historical preview does not mean its authorization remains valid.

## Limits and Troubleshooting {#limits-and-troubleshooting}

| Symptom | Check | Action |
| --- | --- | --- |
| Attachments cannot be selected | Whether you are in the Android client; whether a run or unconfirmed submission is active | Wait for the run to finish and synchronize; select local files with the Android system picker |
| Attachment sending fails | Count, size, UTF-8 validity, and actual image type | Fix the limits above and select again; a rejected attachment does not enter the draft |
| File not found | The file path in workspace | Check the path, then refresh the directory; a read failure is not shown as an empty directory |
| Manual save fails | More than 100,000 bytes, invalid path, existing create target, or missing edit target | Fix content or path; use another path to create, and refresh the current file before editing |
| Approval buttons unavailable | Whether approvals are synchronizing, expired, or missing loaded details | Tap 「核对状态」 (Check status) and reopen the details; the model must request again after expiry |
| File unchanged after approval | Whether the execution receipt succeeded and whether the file changed meanwhile | Read the complete file first; do not repeatedly approve the old approval |

The four instruction and profile files (`assistant/{SOUL,USER,AGENTS}.md` and `subagents/sms/AGENTS.md`) live inside the workspace and support top-of-file Frontmatter `include:` references to split plain-text files inside the workspace; see [Instructions and prompts](instructions.md). The client can edit a specialized subagent's domain instructions under 「设置 → Subagent」 (Settings → Subagent); global assistant instructions, skill switches, identity, and persona are maintained through the server interfaces described in [Conversations](conversations-and-agents.md#session-rules-and-skills).
