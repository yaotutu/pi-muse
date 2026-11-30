# Pi Muse 系统提示词索引

通用模板在 `src/agent/prompts/templates/`，专属模板跟随所属服务。构建产物在 `dist/` 内使用相同的相对路径。模板使用英文，默认面向中文用户返回简体中文。

## 提示词装配

同一能力的提示词维护和输出排查遵循[模型无关的提示词与工具契约](capability-development.md#模型无关的提示词与工具契约)。

- 主对话加载基础提示词、当轮工具说明、助手人设与用户资料、共享助手指令及检索到的记忆。
- 短信实时与归档处理将领域指令和已归纳习惯加入系统提示词，将近期反馈与待处理短信加入本轮输入。短信原文放在 `UNTRUSTED INPUT DATA` 区段。
- Dream 和习惯归纳分别装配所需上下文。工作区指令的读取、`include:` 展开和技能加载见[架构规范](architecture.md#提示词与技能)。
- [日程子助手](../src/modules/agenda/agent/subagent.ts)的 `agenda_search` 按查询条件读取记录，再根据事项的 `completedAt` 生成 `openItems` 和 `completedItems`。只读委派在交接预算内向主助手传递带查询范围的分组事实。涉及写入尝试的委派保留子助手的操作结果与失败说明。所有模型共用这套工具结果和提示词。

- 浏览器 Skill 的外部参考、复核基线和更新方法见[浏览器技能上游参考](../src/modules/browser/docs/skill-upstreams.md)。

## 文件清单与作用说明

| 文件 | 所属 Agent / 模块 | 作用与关键机制 |
| --- | --- | --- |
| [base.md](../src/agent/prompts/templates/base.md) | 主对话助手 | 基础人设骨架、工作区文件边界、能力与安全总约束 |
| [bootstrap.md](../src/agent/prompts/templates/bootstrap.md) | 主对话助手（全新实例首轮） | 全新工作区初始化为 `workspace/assistant/BOOTSTRAP.md` 的一次性破冰引导；一旦 `SOUL.md` 或 `USER.md` 有内容即自动退场 |
| [subagents.md](../src/agent/prompts/templates/subagents.md) | 主对话助手 | 开放聊天路由的专职 Subagent 清单与路由规约 |
| [工具提示词装配](../src/agent/prompts/system-prompt.ts) | 主对话各能力工具 | 按当轮实际可用工具拼装 |
| [information/agent/prompts/subagent.md](../src/modules/information/agent/prompts/subagent.md) | 短信专职 Subagent（聊天态） | 负责主聊天路由过来的短信查询与 `subagents/sms/AGENTS.md` 合并更新 |
| [agenda/agent/prompts/subagent.md](../src/modules/agenda/agent/prompts/subagent.md) | 日程专职 Subagent（聊天态） | 自然语言事项路由后的查询、修改与时间语义 |
| [browser/agent/prompts/subagent.md](../src/modules/browser/agent/prompts/subagent.md) | 浏览器专职 Subagent（聊天态） | 在独立内存上下文中操作共享真实 GUI Chrome，遇登录/验证码发起人工接管 |
| [habits/agent/prompts/consolidate.md](../src/modules/habits/agent/prompts/consolidate.md) | 通用习惯归纳 Worker | 基于消费游标从各领域未消化反馈热缓冲中定期提炼 `add/edit/delete` 行为习惯，不覆盖显式指令、不记录一次性验证码/链接 |
| [information/agent/prompts/realtime.md](../src/modules/information/agent/prompts/realtime.md) | 短信实时单周期 Worker | **默认静默（Default-Silent）基线 + 四级优先级**（用户指令 > 近期未消化反馈 > 已归纳长期习惯 > 默认静默），默认输出简体中文通知与理由 |
| [information/agent/prompts/archive.md](../src/modules/information/agent/prompts/archive.md) | 短信历史归档 Worker | 批量历史分类并可选向习惯库增量提交 `habitOperations`，严禁单批直接发通知 |
| [information/agent/prompts/briefing.md](../src/modules/information/agent/prompts/briefing.md) | 短信历史归档简报 Worker | 归档队列清空后生成至多 1 条 `<= 1200` 字自然语言中文总览简报（严禁透出内部字段名或系统 ID）；有内容审核跳过的条目时自然告知跳过数量 |
| [dream/agent/prompts/consolidate.md](../src/modules/dream/agent/prompts/consolidate.md) | Dream 记忆整理 Worker | 对话沉淀分流规范（区分全局 `USER` / `SOUL` / `INSTRUCTIONS`（助手 `AGENTS.md`）/ `MEMORY` 与待确认队列） |
| [dream/agent/prompts/hard-rules.md](../src/modules/dream/agent/prompts/hard-rules.md) | Dream 记忆整理 Worker | 记忆整理不可覆盖的硬性安全与权限边界约束 |
