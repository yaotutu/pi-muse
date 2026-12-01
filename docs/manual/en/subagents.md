# Specialized Subagents

Pi Muse has one main assistant for everyday conversation, backed by a set of **specialized subagents**. Each subagent encapsulates its own prompts, tools, and rules, and can be invoked by background triggers, routed automatically from main chat, or both.

## Built-in Subagents {#builtin-subagents}

| Name | ID | Triggers | Responsibility |
| --- | --- | --- | --- |
| **SMS Assistant** | `sms` | Chat routing + Background | Screens incoming SMS (default-silent, notifying only for pickup codes, bills, travel, or security alerts), generates archive briefings, and handles SMS queries and `subagents/sms/AGENTS.md` updates from chat |
| **Browser Assistant** | `browser` | Chat routing | Operates the shared real GUI Chrome in an isolated context for multi-step browsing and extraction, requesting manual handoff at `/browser` on login or CAPTCHA gates |
| **Agenda Assistant** | `agenda` | Chat routing | Searches, creates, and updates agenda items: schedules, deadlines, and reminders; see [Agenda, to-dos, and reminders](agenda.md) |
| **Habits Consolidator** | `habits` | Background only | Periodically distills long-term user habits from likes, dislikes, bookmarks, and comments on SMS |
| **Dream Consolidator** | `dream` | Background only | Periodically reviews incremental main-chat messages and proposes long-term memory and profile updates for review |

## How They Work {#how-they-work}

- **Stateless across invocations**: Every subagent runs inside an isolated in-memory session per call with no shared conversation history and creates no session directory. Once finished, it returns a concise result to the main assistant or writes structured outputs to its domain store.
- **Automatic routing**: Just speak naturally in chat (e.g., ask about recent pickup codes, or browse a webpage). The main assistant routes the task to the matching subagent based on its declared capabilities and routing hint.
- **Rule edits are ordinary workspace writes**: When you ask to change SMS filtering rules in chat, the corresponding subagent reads and merges the existing file and then writes the domain file. The write lands directly on disk but keeps path boundaries, symlink refusal, and concurrent version checks; only controlled writes such as `skills.save` need a separate human confirmation.

## Output Channels & Chat Visibility {#output-and-visibility}

Each feature decides where its output belongs:
- **Dedicated views**: The full raw SMS list stays in its own page without cluttering main chat; bring specific items into chat whenever you want to discuss them.
- **Main chat notifications**: Important SMS alerts and archive briefings are posted directly into the main chat window. **All notifications posted into the main chat window are directly visible to the main assistant**, so you can follow up or adjust rules naturally right underneath them.

## Inspecting and Managing Subagents {#inspect-subagents}

The server exposes all registered subagents via `GET /api/subagents`, `GET /api/subagents/:id`, `PATCH /api/subagents/:id`, and `GET/PUT /api/subagents/:id/mcp`, allowing clients to display and manage:
- Identity, trigger modes (`chat` / `background`), unified enabled toggle (`PATCH /api/subagents/:id` governs both chat routing and background schedulers; `sms` defaults to off and auto-enables when SMS sync or SMS upload begins), and self-maintained `routingHint`
- Full built-in system prompts, bound tools, skills, and opt-in MCP bindings
- Linked user instruction files (`AGENTS.md`), `include:` diagnostics, and consolidated habits

The Agenda Assistant has a fixed tool set (item search, create, update, reminder management, and the current-time query) and does not support MCP bindings; the other subagents can still opt in.

To edit explicit SMS rules, edit the SMS domain instructions under 「设置 → Subagent」 (Settings → Subagent), read and write `subagents/sms/AGENTS.md` through `/api/information/preferences`, or ask the assistant in chat to propose an update.

On Android, open More → Subagents → SMS assistant and expand the behavioral habits section to view the full text, add, edit, or confirm deletion of a habit. Manually saved habits apply to subsequent SMS analysis. The section shows the pending feedback count and the last consolidation time and result. Tap the pending count to preview notification summaries and feedback. The dialog shows how many samples are displayed out of the total. Select 立即归纳 (Consolidate now) when feedback is pending. If the run fails, unprocessed feedback remains available for retry.

If a settings request times out or loses its connection, Android reloads the current Subagent. An instruction draft stays in the editor if it differs from the saved text.
