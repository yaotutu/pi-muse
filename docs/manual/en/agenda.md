# Agenda, to-dos, and reminders

This guide explains the 「日程」 (Agenda) capability: one set of **items** carries calendar schedules, to-dos, deadlines, and reminders at the same time. The client has a dedicated 「日程」 page, and chat can record items for you; both read and write the same server-side facts. This page is checked against current server and client source; it is not a test of a released APK.

## Purpose and Scope {#purpose-and-scope}

- **One item model**: Calendar schedules, to-dos, deadlines, and reminders are different fields of the same items, not four separate kinds of record.
- **Independent fields**: The title is required; the schedule, the deadline, and the reminders are each optional, so an item with only a title is valid.
- **The server owns the facts**: Items live in the server's main database, and the client page and the chat assistant read and write the same data. The server never pins an item on its own.
- **Calendar metadata is computed on the device**: The lunar calendar, traditional festivals, and the mainland China 「休」/「班」 (holiday/workday) marks are generated locally by the Android client and need no server endpoint. Item data still lives only on the server.
- **When a reminder is due**, the server marks it as triggered and posts a message in the main conversation. You still decide what to do with the item.

## Prerequisites {#prerequisites}

- The phone is connected to the real server as described in [Quick Start](getting-started.md#connect-mobile-client) and uses an Android client version with the 「日程」 entry; older clients do not have it.
- The 「日」/「周」/「月」 views and the lunar and 「休」/「班」 marks come from the client version; older clients only have the month calendar.
- Reminders are only judged while the server runs. By default the server scans due reminders every 60 seconds and scans once immediately after a restart.
- Chat records items through the 「日程助手」 (Agenda Assistant) subagent, which is enabled by default. You can turn it off under 「设置 → Subagent」 (Settings → Subagent).

## Use Agenda in the Client {#use-in-client}

1. Open 日程 (Agenda) with today selected. A single-pane window opens to the current week (Monday to Sunday), with the calendar above the item list. A tablet in landscape split view opens to the current month, with the calendar on the left and today's items on the right. Rotating the device keeps the selected date and any view you chose manually.
2. Use the toolbar to switch between 「日」/「周」/「月」 (Day/Week/Month). The same row has 「未安排」 (Unscheduled) and search. All three views share one selected date, and the calendar arrows move by day, week, or month depending on the view. In Day or Week view, swipe left on the calendar to move to the next week or right to move to the previous week. The selected weekday stays the same.
3. Pull down from the top of the item list to refresh the items and calendar markers.
4. The entire month grid is visible at once, including months that span six rows. The list shows items for the selected day.
5. Day view is the list for one day: all-day entries first (such as schedules with a date only), then that day's time points ordered by time.
6. Week view is the whole week grouped by day, each group carrying its date heading. Tapping a day in the calendar scrolls the list to that day's group.
7. Besides the Gregorian date, each cell shows the lunar date and the major traditional festivals. Mainland China statutory holidays are marked 「休」 (holiday) and 「班」 (workday) from official yearly data bundled in the client: the bundle covers 2025 through 2027. Years outside that range show no 「休」/「班」 mark but still show the lunar date and traditional festivals.
8. The calendar marks the day's schedule (event icon), deadline (flag icon), and uncancelled reminders (alarm icon).
9. 「未安排」 (Unscheduled) is a separate entry listing the items without a schedule, deadline, or uncancelled reminder.
10. Above the list you can switch between 未完成 (Unfinished) and 全部 (All). Search is global: tap the toolbar search button, enter a keyword from the title or notes, then tap the search icon in the field or press the keyboard’s search key. Search results are not limited by the current view or the selected date, and the scope filter still applies.
11. Tap 「新建事项」 (New item) in the lower right to create an item: the title is required and notes are optional. When you create an item in the day, week, or month view, the form starts with the currently selected date; when you create one from 「未安排」, the form starts without a date. 安排时间 (Schedule) and 截止时间 (Deadline) can take a date only, or a date plus a time. Find undated items under 「未安排」 or through search.
12. After saving the item, choose a date and time in its 提醒 (Reminders) section and confirm to add a reminder. You can reschedule or cancel pending reminders set for a fixed time. Relative reminders follow the schedule or deadline and can be cancelled. Triggered and cancelled reminders keep their recorded status.
13. Open an item to change its title, notes, schedule, and deadline, and to 标记完成 (Mark complete) or 重新打开 (Reopen). The pin icon at the end of a list row pins or unpins the item.
14. Swipe a row right to reveal 标记完成 (Mark complete) or 恢复为未完成 (Reopen). Find completed items under 全部 (All). Swipe left to reveal 删除 (Delete), or use 删除事项 (Delete item) in the details toolbar. Tap the action to proceed. Confirm deletion to permanently remove the item and its reminders.

## View and Record Items in Chat {#use-in-chat}

The main assistant routes explicit agenda requests to the Agenda Assistant. Each call runs in a clean in-memory session with no inherited chat history, and its tool set is fixed to five tools: item search, create, update, reminder management, and the current-time query.

Ask “What's on my agenda today?” and, with a server that supports business references and an Android client that supports agenda previews, you can tap the name of a completed or unfinished item in the reply. The 日程预览 (Agenda preview) card shows the item's latest completion status, dates and times, and a short note above the chat. Tap 关闭 (Close) to continue reading or 查看详情 (View details) to open the full item page. Closing the preview or going back from the item page returns you to the same place in the chat. The links are still available when you reopen the conversation.

- 「提醒我交电费」 (Remind me to pay the electricity bill): creates an unfinished item. Without a date it asks no follow-up question and adds no reminder.
- 「周五提醒我交电费」 (Remind me on Friday to pay the electricity bill): the assistant first checks the server's date and time zone, then stores a reminder. When you give a date without a time, the server uses 09:00. Follow up with “Move it to four in the afternoon” to update that same Friday reminder.
- 「周五下午三点看牙」 (Dentist on Friday at 3 p.m.): stores the schedule start only; it does not guess an end time and does not add a reminder.
- 「最晚周五交」 (Submit by Friday at the latest): stores the deadline date only.

The schedule, deadline, reminders, and completion state are handled independently, and the assistant never infers one from another. To modify, complete, or add a reminder, the assistant first searches saved items with distinctive keywords to obtain a reliable item ID. The search is not limited to a date range, so unfinished items created long ago are still found. When several items match reasonably, the assistant asks you to choose; when nothing matches it says so instead of creating a substitute item and pretending the task is done.

After a successful save, chat shows an item card describing the result (item created, scheduled, reminder created, reminder added, item updated, or item completed). The card only shows the snapshot the server returned; tapping 查看事项 (View item) or 修改时间 (Edit time) opens the same item's detail page by item ID, and everything after that reads and writes the facts stored on the server.

## Time and Reminder Rules {#time-and-reminder-rules}

- **Calendar dates carry no time of day**: Schedules and deadlines given to the day are stored as `YYYY-MM-DD` with no time-zone meaning. Times are stored as ISO 8601 and the server returns UTC timestamps.
- **A time without an offset uses the server time zone**: The server time zone is the `timeZone` field of `GET /api/health`.
- **Absolute reminders carry their own date**: Give a calendar date with an optional time (09:00 by default), or give a moment directly. An item can therefore carry a reminder even without a schedule or deadline.
- **Relative reminders need an anchor**: `before_start` refers to the schedule, `before_due` refers to the deadline, with an offset of 0–43200 minutes. The request is rejected when the item lacks the matching anchor.
- **Completing cancels reminders that have not fired**: Marking an item complete turns its pending reminders into cancelled ones. Reopening the item does not restore them; add them again.
- **Moving an item recalculates relative reminders**: After the schedule or deadline changes, still-pending relative reminders are recalculated against the new anchor; a relative reminder whose anchor was cleared is cancelled.
- **Replacing a reminder keeps its identity**: Replacing a reminder keeps its original reminder ID but returns its trigger state to pending. Cancelling a reminder only changes its state to cancelled and keeps it on the item; nothing is physically deleted.

## Interfaces {#interfaces}

Clients and other integrations use the same server interfaces. The exact fields are defined by the running instance's `/docs` and `/openapi.json`:

| Endpoint | Purpose |
| --- | --- |
| `GET /api/agenda/items` | Query items. `status` defaults to `open` (unfinished) and accepts `completed` or `all`; `q` matches title and notes; `from`/`to` are calendar-date ranges, `from` inclusive and `to` exclusive |
| `GET /api/agenda/items/:id` | Read one item with its reminders |
| `POST /api/agenda/items` | Create an item, optionally with schedule, deadline, and reminders |
| `PATCH /api/agenda/items/:id` | Update selected fields; `notes`/`schedule`/`due` set to `null` clears them |
| `DELETE /api/agenda/items/:id` | Permanently delete an item and its reminders |
| `POST /api/agenda/items/:id/reminders` | Append a reminder to an item |
| `PATCH /api/agenda/items/:id/reminders/:reminderId` | Replace a reminder |
| `DELETE /api/agenda/items/:id/reminders/:reminderId` | Cancel a reminder |

The `agenda_updated` event on the connection-level notification stream `GET /api/events` means that an item or reminder changed; read the item list again when you receive it.

The calendar views add no server endpoint: the lunar dates, traditional festivals, and mainland China 「休」/「班」 marks are all computed locally by the Android client and change with the client version.

## Limits and Troubleshooting {#limits-and-troubleshooting}

| Symptom | Check | Action |
| --- | --- | --- |
| No system notification appeared on the phone | Whether the server is running and system push is configured | The default setup has no phone push channel. Open the main conversation for the reminder message or the 「日程」 page for its trigger status. |
| The reminder time differs by a few hours | Whether the write carried a time-zone offset | A time without an offset uses the server time zone; compare it with `timeZone` from `GET /api/health`. |
| "Friday" landed on the wrong date | Which date the assistant used | Relative dates use the server's local date and do not follow the phone's time zone. |
| You only wanted a note and were asked follow-up questions | Whether the request carried a date | Without a date, only an unfinished item is created, with no follow-up and no reminder. |
| An old item cannot be found | Whether the search was limited to a date range | The assistant's search is not limited to a date range; give more specific keywords if it still finds nothing. |
| A reminder came back after completion | Whether the item was reopened | Completing cancels pending reminders, and reopening does not restore them; add them again. |
| The card time differs from the detail page | Whether the item was changed elsewhere | The card is the snapshot taken at save time; the detail page reads the latest facts by item ID. |
| A write produced no receipt | Whether the network dropped or timed out | Read the item again to verify the result; do not resend the same write. |
| A year shows no 「休」/「班」 mark | Whether that year falls in the official data bundled with the client | The bundle covers 2025 through 2027; other years show no 「休」/「班」 mark but still show the lunar date and traditional festivals. |
