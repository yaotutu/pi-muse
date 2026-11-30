<div align="center">

<img src="docs/assets/brand/client/icon.png" width="112" alt="Pi Muse 品牌企鹅">

# Pi Muse

[English](README.md) | [简体中文](README.zh-CN.md)

**基于 [pi](https://github.com/earendil-works/pi) 的自部署 AI 助手，陪你处理日常事务**

聊天、阅读、记忆与计划跟进——用原生手机界面操作，让服务端掌握在自己手里。

**[下载 Android APK](https://github.com/yaotutu/pi-muse-flutter/releases/latest/download/app-release.apk)** · [移动客户端](https://github.com/yaotutu/pi-muse-flutter) · [用户手册](docs/manual/index.md)

[能做什么](#能做什么) · [快速开始](#快速开始) · [安全与隐私](#安全与隐私) · [开发](#开发与-api)

</div>

连接、使用和功能入口见 [Flutter 客户端](https://github.com/yaotutu/pi-muse-flutter)。安装版本请核对[版本说明](https://github.com/yaotutu/pi-muse-flutter/releases/latest)。

## 能做什么

Pi Muse 面向个人自用，是单用户、单一助手，不是团队平台或聊天平台机器人。服务端负责模型执行与后台工作，手机负责对话、阅读、审阅修改和管理结果。

- **单一助手，多会话。** Flutter 客户端默认打开主聊天，可在侧栏创建和切换专题会话。查看流式回复、发送附件、浏览执行记录并反馈消息。各会话分别保存历史，共享助手设置、技能与工作区。
- **定时任务。** 通过聊天创建一次性或每日任务，在会话详情的「定时任务」中查看该会话的记录。
- **日程、待办与提醒。** 同一批事项同时承载安排时间、截止时间和提醒。Flutter 客户端有独立的「日程」页，聊天里也能让助手代为记录和修改。提醒到点后，服务端将它标为已触发，并在主会话留下提醒消息。默认部署未配置手机推送渠道。
- **记忆、指令和专职 Subagent。** 服务端维护助手与用户资料、共享指令、技能与长期记忆。Flutter 设置提供 Subagent 与 MCP 管理。可选的 Dream 整理记忆并提出待审阅建议。

### 查看工作区修改与审批

模型在工作区边界内读写文件，保留并发版本校验并记录执行步骤。技能保存等受控操作需要完整预览和人工审批，审批绑定当时的操作版本。

### 后台工作，也有明确边界

定时任务需要服务端持续运行。任务支持**一次性和每日**。定时执行独立在后台运行，同一会话可以继续聊天。任务可以写回会话、请求通知或静默执行。停机错过的一次性任务会跳过，失败的任务需手动重试。

Android 短信同步需要系统权限。首次上传可自动开启短信 Subagent，重要通知追加到 `main`。同步和历史导入的操作见 [Flutter 客户端](https://github.com/yaotutu/pi-muse-flutter)。

### 需要时，使用真实浏览器

启用浏览器工具并准备好系统 Chrome（或配置 `tools.browser.cdpUrl`）后，Pi Muse 操作的是**完整带界面的真实 Google Chrome**，绝不用 headless 替代。手机与电脑端均通过响应式 `/browser`（或 `web/` 浏览器工作台）经 `/ws/browser` 直接操作同一个 Chrome，支持手机/桌面视口切换、触控滚屏与双指缩放、原生中文输入条、实时文件上传/下载与人工接管（`request_handoff`），不再需要 VNC/noVNC 网关，HTTP 与 HTTPS 均可直接工作。部署与使用细节见[真实浏览器指南](docs/manual/browser.md)。

## 快速开始

### 1. 运行自己的服务端

准备 Node.js **24.18.0+**、`package.json` 声明的 pnpm 版本，以及与 Pi Muse 当前 pi provider 兼容的模型接口。当前适配器使用 pi 的 `openai-completions` API；仅有“OpenAI 兼容”标签，不代表所有提供方、模型和功能都能使用。图片理解还要求模型本身具备视觉能力，Pi Muse 不会自动换模型。

在准备运行服务端的主机上执行：

```sh
git clone https://github.com/yaotutu/pi-muse.git
cd pi-muse
pnpm install --frozen-lockfile
mkdir -p .pi-muse
cp -n config.example.json .pi-muse/config.json
chmod 600 .pi-muse/config.json
```

如果配置已经存在，直接编辑，不要覆盖。启动前，在 `.pi-muse/config.json` 中设置强随机 `server.accessKey`，以及自己的 `model.baseUrl`、`model.id` 和 `model.apiKey`。地址填写 API 根地址，不是完整的 `/chat/completions` 路径。模型限制和可选工具见[配置说明](docs/manual/configuration.md)。

```sh
pnpm build
pnpm start
```

API 默认端口为 `12330`。在服务端主机打开 `http://127.0.0.1:12330/docs`，查看当前运行实例的接口文档。源码开发可改用 `pnpm dev`。

无桌面 Linux 服务器可先配置实例，再按[真实浏览器指南](docs/manual/browser.md)运行精简 `Xvfb + Chrome + Node` Docker 容器。它使用相同的默认宿主 API 端口，不要与本地服务同时占用该端口。

### 2. 连接手机

1. [下载最新稳定 Android APK](https://github.com/yaotutu/pi-muse-flutter/releases/latest/download/app-release.apk)，安装并打开 Pi Muse。连接自己的服务端不需要重新编译客户端。
2. 首次打开应用时填写连接信息。已连接时，可以进入「设置 → 服务器连接」修改。
3. 填写手机可访问的服务端根地址，例如 `http://192.168.1.100:12330`，以及 `server.accessKey`，不是模型 API key。不要附加 `/api` 或 `/docs`；真机上的 `localhost` 指向手机本身。
4. 首次点击「连接」，修改已有连接时点击「保存并连接」。
5. 打开「聊天」，发送一条消息并确认收到模型回复。

直接支持 HTTP，不要求域名、证书或反向代理，但 HTTP 没有传输加密。请优先使用可信网络，并妥善保护远程入口。详细网络设置和连接恢复见[快速上手](docs/manual/getting-started.md)。

## 安全与隐私

- **自部署，不等于离线 AI。** 配置的外部模型提供方会收到当前任务所需的提示词、附件和上下文。模型请求不会因为自部署而留在本机。
- **保护本地数据。** 会话、资料、记忆、工作区文件、任务状态和诊断追踪在本地明文保存，没有静态加密。配置和签名材料同样敏感，请保护实例目录与备份。
- **凭据各归其位。** 模型 Key 留在受保护的服务端配置与内存。App 用 AccessKey 认证，持久化服务地址和 Session Token。
- **工具权限边界。** 模型无 Shell，文件访问限定在工作区。受控操作保留完整的人工审批。网络默认允许公网 HTTP(S)，并保留 SSRF 防护。外部网页等内容按不可信数据处理。
- **了解手机的边界。** 前台重连不等于后台常驻交付；语音输入／转写和锁屏系统推送尚未实现。

## 开发与 API

Pi Muse 是基于 TypeScript、Hono 和 pi SDK 的单进程模块化服务。pi 管理助手执行与会话历史，Pi Muse 提供个人助手能力、存储、审批边界、调度与公开 API。

HTTP 负责管理与请求。聊天使用 **AG-UI SSE 执行流**，独立的 **`/api/events` 通知流**负责共享状态与失效通知。当前 HTTP/SSE 契约位于 `src/http/contracts/`，生成运行实例的 `/docs` 和 `/openapi.json`；接入其他客户端时以这些为准，不从截图猜协议。

- [用户手册](docs/manual/index.md) — 安装与日常使用（[指令与提示词](docs/manual/instructions.md)、[日程、待办与提醒](docs/manual/agenda.md)） · [健康](docs/manual/health.md)
- [开发](docs/development.md) · [架构](docs/architecture.md) · [功能模块开发指南](docs/capability-development.md) · [API 开发](docs/api-development.md) · [客户端接入指南](docs/client-integration-guide.md) · [接入须知记录](docs/client-notes.md)
- [定时任务开发规范](docs/scheduled-task-development.md) · [用户通知开发规范](docs/notification-development.md)
- [Flutter Android 仓库](https://github.com/yaotutu/pi-muse-flutter) · [服务端开发规则](AGENTS.md)

## 致谢

- [pi](https://github.com/earendil-works/pi) — 助手执行与会话管理
- [nanobot](https://github.com/HKUDS/nanobot) — 个人助手设计参考
- Muse — 界面与交互设计参考
