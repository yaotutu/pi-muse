# 浏览器技能上游参考

本文供维护者追踪外部项目的更新，不是 Agent 执行指南。实际运行资源是 [Browser Skill](../agent/skills/browser/SKILL.md)，可执行操作由 [Pi Muse 的 `browser` 工具](../agent/browser.ts)提供。以下来源是设计参考，不是运行时依赖；当前没有直接移植它们的脚本。

| 上游来源 | 上次复核基线 | 已借鉴 | 值得跟进 |
| --- | --- | --- | --- |
| [Vercel Labs · Agent Browser Skill](https://github.com/vercel-labs/agent-browser/blob/main/skills/agent-browser/SKILL.md)（优先） | 首次参考版本未记录 | 快照 → 元素引用 → 操作；按场景组织可调用配方 | 新标签跟踪、分页终止条件、下载状态、元素引用失效恢复 |
| [Microsoft · Playwright CLI Skill](https://github.com/microsoft/playwright-cli/blob/main/skills/playwright-cli/SKILL.md) | 首次参考版本未记录 | 先说明如何接入已有浏览器，再给快速上手和场景指南 | 连接故障分类、批量操作的错误处理、页面状态验证 |
| [Playwright · Best Practices](https://playwright.dev/docs/best-practices) | 首次参考版本未记录；以文档复核日期追踪 | 优先按可访问名称和上下文定位；等待可验证状态，而非固定延时 | 定位与等待实践、可重现的回归测试方法 |

## 复核方法

1. 从上游文件的历史查看自上次复核以来的变动。第一次正式复核记录实际阅读的 commit SHA（无需和首次参考版本做推测性比较）；不提供对应提交的文档，记录复核日期。
2. 优先评估可用现有工具契约表达的场景。可机械执行或校验的步骤写进工具代码并加回归测试，而不是让 Agent 照文字模拟脚本。
3. 不直接跟进上游 CLI、Shell、CDP 接入方式或与 Pi Muse 安全边界不兼容的能力。若将来实际引入上游代码，先检查对应版本的许可证与署名要求，再记录来源和固定版本。
4. 更新上表基线及采纳内容。Pi Muse 的连接方式、共享 Chrome 和人工接管以本仓实现为准。
