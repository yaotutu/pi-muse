# Pi Muse 手册

本手册介绍 Pi Muse 服务端和客户端的安装、连接、日常使用与安全边界。现役客户端是独立的 Flutter Android 客户端（`pi-muse-flutter`），旧的 React Native 客户端已退役。内容按当前仓库源码核对；当前源码不自动等于某个已发布安装包，客户端实际能力以对应版本说明为准。

## 从哪里开始 {#where-to-start}

- [快速上手](getting-started.md)：安装服务端、连接 Android 客户端、发送消息并收到回复。
- [对话与会话](conversations-and-agents.md)：发送和停止对话、切换会话、重置会话与删除会话。
- [专职子代理（Subagents）](subagents.md)：了解内置 5 个专职子代理、自动路由、规则编辑与配置检视。
- [指令与提示词](instructions.md)：了解三层提示词结构、工作区四份托管文档与顶部 Frontmatter `include:` 拆分引用。
- [附件、文件与审批](files-and-approvals.md)：区分消息附件、工作区文件和受控写入的人工审批。
- [任务与网页监控](tasks-and-monitors.md)：通过聊天工具管理定时任务和网页监控，查看执行记录。
- [日程、待办与提醒](agenda.md)：在「日程」页管理日历安排、待办、截止时间与提醒，或让助手在聊天里记录事项。
- [目标与里程碑](goals.md)：长期目标的概念、模型上下文注入与聊天管理方式，区分目标和定时执行。
- [记忆与 Dream](memory-and-dream.md)：管理长期记忆、配置整理并处理待决建议。
- [资料与设置](profile-and-settings.md)：管理外观、连接、MCP 服务、Subagent、短信同步与应用更新，查看助手资料与形象的服务端入口。
- [核心能力](usage.md)：查看任务、目标、记忆、浏览器与数据边界概览。
- [配置说明](configuration.md)：查询服务端配置字段和数据目录。
- [真实浏览器](browser.md)：使用带 GUI 的真实 Chrome、手机端 `/browser` 操控与精简 Docker 部署。
- [开发入口](development.md)：本地文档站、业务开发和接口文档。
- [常见问题](troubleshooting.md)：排查连接、AccessKey、模型、附件和审批。

仓库内 `web/` 用于 HTTP/SSE 联调与验证；现役产品客户端是独立的 Flutter Android 应用。对接接口时，以运行中服务端的 `/docs` 和 `/openapi.json` 为准。
