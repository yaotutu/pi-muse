# Pi Muse 系统提示词目录（System Prompts Index）

本目录是 Pi Muse 服务端**唯一托管的所有系统提示词事实源**（全英文编写，内置跨语言输出支持，默认面向中文用户体验返回简体中文内容）。构建时会一并复制到 `dist/prompts/`，开发模式下实时从磁盘读取，不支持数据目录覆盖。

## 提示词装配

- 主对话加载基础提示词、当轮工具说明、助手人设与用户资料、共享助手指令及检索到的记忆。
- 短信实时与归档处理将领域指令和已归纳习惯加入系统提示词，将近期反馈与待处理短信加入本轮输入。短信原文放在 `UNTRUSTED INPUT DATA` 区段。
- Dream 和习惯归纳分别装配所需上下文。工作区指令的读取、`include:` 展开和技能加载见[架构规范](../docs/architecture.md#提示词与技能)。

## 文件清单与作用说明

| 文件 | 所属 Agent / 模块 | 作用与关键机制 |
| --- | --- | --- |
| [assistant/base.md](assistant/base.md) | 主对话助手 | 基础人设骨架、工作区文件边界、能力与安全总约束 |
| [assistant/bootstrap.md](assistant/bootstrap.md) | 主对话助手（全新实例首轮） | 全新工作区初始化为 `workspace/assistant/BOOTSTRAP.md` 的一次性破冰引导；一旦 `SOUL.md` 或 `USER.md` 有内容即自动退场 |
| [assistant/subagents.md](assistant/subagents.md) | 主对话助手 | 开放聊天路由的专职 Subagent 清单与路由规约 |
| `assistant/tools/*.md` | 主对话各能力工具 | 随当轮实际可用工具动态拼装（`files` / `current-time` / `write` / `database` / `instructions` / `skills` / `memory` / `schedule` / `monitor` / `goal` / `weather` / `web` / `browser` / `mcp`） |
| [subagents/sms-chat.md](subagents/sms-chat.md) | 短信专职 Subagent（聊天态） | 负责主聊天路由过来的短信查询与 `subagents/sms/AGENTS.md` 合并更新 |
| [subagents/browser.md](subagents/browser.md) | 浏览器专职 Subagent（聊天态） | 在独立内存上下文中操作共享真实 GUI Chrome，遇登录/验证码发起人工接管 |
| [habits/consolidate.md](habits/consolidate.md) | 通用习惯归纳 Worker | 基于消费游标从各领域未消化反馈热缓冲中定期提炼 `add/edit/delete` 行为习惯，不覆盖显式指令、不记录一次性验证码/链接 |
| [sms/realtime.md](sms/realtime.md) | 短信实时单周期 Worker | **默认静默（Default-Silent）基线 + 四级优先级**（用户指令 > 近期未消化反馈 > 已归纳长期习惯 > 默认静默），默认输出简体中文通知与理由 |
| [sms/archive.md](sms/archive.md) | 短信历史归档 Worker | 批量历史分类并可选向习惯库增量提交 `habitOperations`，严禁单批直接发通知 |
| [sms/briefing.md](sms/briefing.md) | 短信历史归档简报 Worker | 归档队列清空后生成至多 1 条 `<= 1200` 字自然语言中文总览简报（严禁透出内部字段名或系统 ID）；有内容审核跳过的条目时自然告知跳过数量 |
| [dream/consolidate.md](dream/consolidate.md) | Dream 记忆整理 Worker | 对话沉淀分流规范（区分全局 `USER` / `SOUL` / `INSTRUCTIONS`（助手 `AGENTS.md`）/ `MEMORY` 与待确认队列） |
| [dream/hard-rules.md](dream/hard-rules.md) | Dream 记忆整理 Worker | 记忆整理不可覆盖的硬性安全与权限边界约束 |
