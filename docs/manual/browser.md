# 真实浏览器指南 {#browser}

Pi Muse 提供**完整、带 GUI 的真实 Google Chrome**，并与手机端、桌面端和助手工具共享同一个浏览器实例、标签页与持久登录态。

## 附着模式（唯一运行形态） {#attach-mode}

服务端**不拉起浏览器进程**，只通过 CDP 附着一个「以普通方式启动」的真实 Chrome：浏览器本体不带任何自动化注入标志（无 `--enable-automation`、无 Playwright 注入参数），启动指纹与日常 Chrome 一致，最大化避免 Google 等站点的风控误拦。使用步骤：

1. **启动 Chrome**：运行 `scripts/attach-browser-chrome.sh`（见下方「启动脚本」），或自行以 `--remote-debugging-port=9222 --user-data-dir=<目录>` 拉起任意 Chrome（想复用日常登录态也可以附着自己开着的 Chrome，代价是助手能看到该 profile 下的一切）。
2. **配置服务端**：在 `config.json` 设置 `tools.browser.cdpUrl`（无凭据的 `http(s)://` 或 `ws(s)://` 地址，如 `http://127.0.0.1:9222`）。
3. **懒附着与自愈**：服务端第一次标签/帧流/Agent 工具调用时才连接目标 Chrome；Chrome 被关闭、崩溃或自动更新重启后状态会被干净清理并报「无法附着浏览器」，Chrome 重新可用后**下一次操作自动重附着**，无需重启服务。未配置 `cdpUrl` 或 Chrome 未启动时，浏览器工具与 `/browser` 相关接口返回 `BROWSER_UNAVAILABLE`（HTTP 503）。

## 启动脚本 {#attach-script}

`scripts/attach-browser-chrome.sh` 以普通命令行拉起系统 Chrome 并等待调试端点就绪，幂等（端点已存在时直接复用）：

```sh
scripts/attach-browser-chrome.sh [profile目录]
```

- `PI_MUSE_CDP_PORT`：调试端口，默认 `9222`；
- `PI_MUSE_BROWSER_PROFILE`：profile 目录，默认 `./.pi-muse/runtime/browser/profile`（即 `DATA_DIR/runtime/browser/profile/`，持久登录态保存在这里）；
- `PI_MUSE_CHROME`：Chrome 可执行文件路径（默认按平台探测 macOS 系统 Chrome / Linux `google-chrome-stable`）；
- `PI_MUSE_BROWSER_WINDOW_SIZE`：窗口尺寸，默认 `1440x900`。

Linux 服务器无桌面时需先准备 X server（Docker 形态由容器入口自动完成）。

## Docker 无桌面 Linux 服务器 {#docker}

使用项目根目录 `Dockerfile` 与 `compose.browser.yaml` 运行精简单容器（仅 `Xvfb + google-chrome-stable + Node`），无需安装 X11 转发或 VNC/noVNC，仅对外暴露 API 端口 `12330`。容器入口自动完成「启动 Xvfb → 普通命令行拉起 Chrome（调试端口默认 `9222`，可用 `BROWSER_CDP_PORT` 调整）→ 配置缺省时注入 `tools.browser.cdpUrl` → 启动 Node 并验证附着链路」。

## 真实浏览器操控页 `/browser` {#viewer}

在新版 Flutter 客户端的聊天页，点顶部「浏览器操控」即可在 Pi Muse 内查看和操作共享浏览器。助手请求接管时，聊天会显示原因和「打开操控页」按钮。处理完后点「我已完成」，再点「返回聊天」。本机文件上传和下载保存请使用桌面浏览器的操控页。

唯一操控页 `/browser` 用于临时接管 Agent 正在使用的 Chrome。手机和电脑共用同一地址；网页工作台仍保留「浏览器」视图。

- **认证与免密直开**：
  - 客户端可通过已登录的 Bearer Token 调用 `POST /api/browser/viewer-ticket` 换取 10 分钟有效的一次性 `launchPath`，用同源 `/browser/launch?ticket=...` 打开；服务端签发 `HttpOnly; SameSite=Strict` 会话 cookie（仅限 `/api/browser/*` 且不包含 `viewer-ticket`）并 `303` 跳转到 `/browser`。服务端配置 `tools.browser.viewerTicket` 后，`/browser/launch?ticket=<配置值>` 还是一个可重复使用、永不过期的固定启动链接，适合书签与多设备收藏（该固定凭据是局域网便利凭据，不要外传）。
  - 直接访问 `/browser` 时，若服务端未设置 `server.accessKey`，页面自动静默完成一次无密钥会话认证并连上 `/ws/browser`；若已配置 `server.accessKey`，则弹出访问密钥输入框登录（并在初始化时立即清除 URL 中的 `?accessKey`/`?key` 查询参数）。
- **协议与网络兼容**：自动使用当前访问协议的同源 `http(s)://` 与 `ws(s)://`，HTTP 局域网与 HTTPS 反向代理均可直接使用（反代需透传 `/ws/browser` Upgrade 头）。
- **接管**：顶部显示 Agent 请求处理的事项，通知发出前会切到目标标签页。点击网页输入框后，从底栏点「输入」调出手机键盘并发送文本；收起键盘后点「我已完成」交回 Agent。「更多」中保留导航、标签管理、文件和拖动模式。
- **触屏与输入**：单指短按触发页面点击并显示波纹反馈；默认「滚屏」模式下滑动发送页面滚轮，切换为「拖动」模式可拖拽/框选；双指捏合对画面做 `1x–4x` **页内缩放**（不改变共享视口）。鼠标右键会照常转发到共享浏览器：页面自带的**自定义右键菜单**正常弹出可见；驱动页的原生右键菜单被服务端抑制（CDP 投屏捕获不到浏览器 UI，原生菜单不可见且会吞掉后续输入），因此普通网页上右键不会有可见反应，属预期行为。输入条直接调用系统中文/英文输入法并通过 WS `insert_text` 发送到 Chrome 当前焦点，明文 HTTP 局域网也可正常使用输入法。
- **视口是全局只读状态**：视口（默认桌面 `1280×800`）由服务端统一持有，**所有连接端、`web/` 联调台与助手工具共享同一份**；操控页只读展示、不提供任何切换/适配按钮。需要其他视口（如手机比例）时由 Agent 工具或自动化通过 `PUT /api/browser/viewport` / WS `viewport` 消息设置（320–2560 收口），所有端同步生效——这保证手机看到的画面与助手实际操作的页面始终一致。
- **标签、文件与人工接管（Handoff）**：
  - 标签页列表位于「更多」中（新建/切换/关闭）；「文件」徽标由 WS `files` 事件实时更新，网页弹出上传选择器或触发下载时会弹出横幅提示（`DATA_DIR/runtime/browser/downloads/`）。
  - 遇到登录、扫码、短信或图形验证码时，助手调用 `request_handoff` 暂停并通过工作区 `/api/events`（`browser_updated`）与 `/ws/browser` 实时通知各端；用户在操控页完成人工操作后点击「我已完成」（`DELETE /api/browser/handoff`）即可通知助手继续。

## 助手能力与安全边界 {#agent-and-security}

- **统一 `browser` 工具**：支持 `status`、`tabs`（`list`/`new`/`close`/`activate`）、`navigate`、`back`/`forward`/`reload`、`snapshot`（无障碍树 + `ref`）、`screenshot`（JPEG 画面视觉回看）、`act`（1–20 步 `click`/`type`/`press`/`scroll`/`hover`/`select`）、`wait` 与 `request_handoff`。
  - Agent 可用 `navigate_and_snapshot` 一次完成导航、等待和快照，用 `close_tabs` 按明确的标签 ID 批量收尾；批量操作会跳过正在等待人工接管的标签。
- **专用 `browser` 子代理角色**：内置提示词位于 `src/modules/browser/agent/prompts/subagent.md`。可以通过 `subagent` 的 `single` 或 `chain` 模式调用。`parallel` 模式拒绝该子代理，以保证共享浏览器由单个子代理操作。
- **不可信与隐私边界**：不向模型提供任意 JavaScript `evaluate`，也不暴露 cookie、localStorage 或密码原文；默认拦截回环与私网目标（本地测试可显式设 `tools.browser.allowPrivateTargets: true`）；网页文本与截图均视为不可信外部数据。

相关参考：

- [配置说明](configuration.md#real-browser)
- [资料与设置](profile-and-settings.md#real-browser)
- [常见问题](troubleshooting.md#browser-cannot-open)
