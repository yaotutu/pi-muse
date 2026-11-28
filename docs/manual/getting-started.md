# 快速上手指南

本页介绍从零配置并启动 Pi Muse 服务端，连接 Android 手机客户端，发送消息并收到回复。完整配置字段以[配置说明](configuration.md)为准；会话管理、附件、工作区文件和审批的日常操作分别见[对话与会话](conversations-and-agents.md)和[附件、文件与审批](files-and-approvals.md)。

本手册按当前仓库源码核对编写；源码能力不自动等于某个已发布安装包的能力。使用发布版时，以该版本实际界面和版本说明为准。

## 前提 {#prerequisites}

- **Node.js**：`>= 24.18.0`
- **pnpm**：`12.10.1`
- **大模型服务**：提供可用的 `baseUrl`、模型 `id` 和供应商 `apiKey`，并兼容 Pi Muse 当前 pi 的 `openai-completions` 适配。标注为 OpenAI 兼容不代表所有模型和功能都能使用，边界见[配置说明](configuration.md)。图片理解还要求所配置模型自身支持图片输入。
- **手机客户端**：独立的 Flutter Android 客户端（仓库 `pi-muse-flutter`，包名 `com.pimuse.pi_muse_flutter`），只发布 Android 安装包，没有 iOS 版本。当前手册中的手机入口来自客户端源码核对，不等同于已发布 APK 的实测结论。

## 安装与配置 {#install-and-configure}

1. 在准备运行服务端的主机上克隆代码并安装依赖：

   ```sh
   git clone https://github.com/yaotutu/pi-muse.git
   cd pi-muse
   pnpm install
   ```

2. 初始化配置文件。若 `.pi-muse/config.json` 已存在，直接编辑它，不要覆盖：

   ```sh
   mkdir -p .pi-muse
   cp -n config.example.json .pi-muse/config.json
   chmod 600 .pi-muse/config.json
   ```

3. 编辑 `.pi-muse/config.json`，把示例值替换为自己的服务地址、模型和密钥。`server.accessKey` 使用足够长的随机值，不要沿用示例：

   ```json
   {
     "schemaVersion": 1,
     "server": {
       "host": "0.0.0.0",
       "port": 12330,
       "accessKey": "your-secure-access-key"
     },
     "model": {
       "baseUrl": "https://your-provider.example/v1",
       "id": "your-model-id",
       "apiKey": "your-model-api-key"
     }
   }
   ```

### 关键配置区分 {#important-configuration-distinctions}

- **`model.apiKey` 与 `server.accessKey` 切勿混淆**：
  - `model.apiKey` 是调用外部大模型供应商的 API 凭据，只由服务端使用。
  - `server.accessKey` 是 Pi Muse 服务端访问密钥，用于手机客户端和 Web 工作台换取会话 Token。
- **`model.baseUrl`** 填 API 根地址，例如 `https://api.openai.com/v1`，不要追加完整的 `/chat/completions`。
- **`server.host`** 默认 `0.0.0.0`，监听所有网卡，便于手机从局域网访问；若只在本机访问，可设为 `127.0.0.1`。
- 更多工具与运行时字段见[配置说明](configuration.md)。

## 启动服务 {#start-service}

开发调试模式：

```sh
pnpm dev
```

该命令以源码监听模式运行，默认监听所有网卡的 `12330` 端口；在服务端本机可访问 `http://127.0.0.1:12330`。

生产构建运行：

```sh
pnpm build
pnpm start
```

`pnpm start` 启动编译后的 API 服务，不会自动托管开发者 Web 工作台；如需工作台，见[开发入口](development.md)。

Pi Muse 服务端还承载定时提醒扫描、Dream 记忆整理和网页监控等周期性职责。为保证提醒和客户端连接可用，建议部署在常开主机上，并按需要使用 tmux、pm2 或 systemd 等进程管理工具。

服务重启不会补跑已过期的一次性提醒，失败任务也不会自动重新调用模型或工具。客户端断开聊天连接（如切后台或退出应用）不会取消正在执行的一轮，服务端会在后台继续完成并保存历史；仅显式停止、超时、重置/删除会话或服务关闭会取消运行，且已经完成的工具操作不会回滚。

## 连接手机客户端 {#connect-mobile-client}

1. 安装客户端。到 [Flutter Releases](https://github.com/yaotutu/pi-muse-flutter/releases) 下载与设备架构匹配的安装包：
   - 首次安装或不确定设备架构时，下载通用包 `app-release.apk`。
   - 发布页提供拆分包时，可按设备架构选择 `arm64-v8a`、`armeabi-v7a` 或 `x86_64`。
   - 后续覆盖安装需要相同的包名和签名；设备上装的是开发调试包时，先卸载调试版（卸载会清除该客户端的本机数据）。
   - 该客户端只发布 Android 正式包，没有 iOS 安装包。
2. 确认手机能访问服务端：
   - 手机可直接通过 HTTP 连接局域网或远程服务端；域名、证书和 HTTPS 反向代理都不是必需项。
   - 不要在手机上填写 `localhost` 或 `127.0.0.1`。手机里的 `localhost` 指向手机自身，不是运行服务端的电脑。
   - 局域网使用时，填写电脑的真实局域网地址，例如 `http://192.168.1.100:12330`，并确认电脑防火墙允许 `12330` 入站。
3. 打开 Pi Muse：
   - 尚未连接时，应用显示居中的欢迎登录页，填写地址和密钥后点击「连接」。
   - 已连接后，从底栏「设置」进入「服务器连接」，在同一张表单中查看或修改地址与密钥，按钮为「保存并连接」。
4. 在表单中填写：
   - 「服务器地址」：服务端基础地址，不带 `/api`、`/docs` 或路径末尾斜杠。
   - 「访问密钥」：配置文件中的 `server.accessKey`，不是 `model.apiKey`。
5. 点击「连接」或「保存并连接」。客户端先用当前地址和访问密钥向服务端换取会话 Token，验证通过后才写入本机配置；验证失败时保留原连接配置，不会覆盖。
6. 失败时按页面提示区分原因：「访问密钥不正确，请核对后重试」表示服务端拒绝了密钥；「连接未保存，请检查服务器地址和网络」表示地址格式不合法或网络不可达。

客户端只保存服务地址和服务端签发的 Token，访问密钥不落盘。换用其他服务器地址时，若本机还有正在生成的回复或未发送草稿，应用会先弹出「更换服务器连接？」确认，说明保存新连接会停止本机进行中的回复并清空本机会话草稿；该操作不删除服务器上的任何记录。

## 发送消息并收到回复 {#send-first-real-reply}

1. 点击底栏「聊天」进入主聊天。点左上角菜单打开侧边栏，可新建或切换会话，顶部居中显示当前会话名。
2. 输入消息，按需要点输入框左侧「添加附件」选择图片或文本，随该条消息一起发送。
3. 回复流式显示。模型对普通工作区文件的 `write` / `edit` 直接落盘，不再逐项审批；受控操作（例如 `skills.save`）才会挂起，等待完整预览与人工审批。
4. 生成中可点输入框右侧的「停止回复」。如果这一轮从本机发起，输入下一条或添加附件后可选「停止并发送」，客户端确认上一轮停止并同步历史后才发送。
5. 服务端未保存这条消息时，聊天区会提示「服务器未保存这条消息，草稿已恢复」，文字与附件回到输入框草稿；若草稿位已被占用，可用「切换未发送草稿」找回，不要直接重发。

聊天右上角的「会话详情」打开当前会话的执行记录、审批与定时任务面板，详见[对话与会话](conversations-and-agents.md)。附件与安全边界见[文件与审批](files-and-approvals.md)。

## 网络安全边界 {#network-security-boundaries}

- **局域网访问**：`server.host` 为 `0.0.0.0` 时必须设置强随机 `server.accessKey`，防止同一局域网内的未授权设备调用。
- **HTTP 与远程访问**：HTTP 可正常连接，但 AccessKey、Token 和聊天内容没有传输加密。优先在可信网络使用；HTTPS 或安全虚拟组网是可选增强，不是启动或连接前提。
- **实例数据保护**：`.pi-muse/` 包含模型 API key、服务访问密钥、token 签名密钥以及明文会话和记忆数据。不要公开目录或上传备份。

## 验证服务 {#verify-service}

服务启动后，可在服务端本机检查：

- **健康检查**：`http://127.0.0.1:12330/api/health`，返回服务状态和模型配置是否就绪。
- **接口文档**：`http://127.0.0.1:12330/docs`，由当前运行实例自动生成。
- **OpenAPI 规范**：`http://127.0.0.1:12330/openapi.json`。

健康检查通过不等于模型请求可用。请以手机成功发送消息并收到外部模型的回复，确认安装、连接与模型配置这条链路已打通。
