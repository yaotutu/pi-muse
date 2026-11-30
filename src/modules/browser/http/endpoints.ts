import * as browser from "./browser-contract.js";
import { errorResponse } from "../../../http/contracts/schemas.js";
import type { EndpointSpec } from "../../../http/contracts/endpoint-spec.js";

export const browserEndpoints: EndpointSpec[] = [
  // ---- 真实浏览器 ----
  {
    operationId: "getBrowserStatus",
    method: "get", path: "/api/browser/status", tag: "浏览器", summary: "查询真实浏览器运行与状态概览",
    hint:
      "无论 tools.browser.enabled 是否开启都会注册；查询不会触发浏览器懒附着。" +
      "返回 enabled、running、viewerPath（enabled 时为 /browser）、当前视口 viewport、已知标签统计、待上传/下载计数及人工接管 handoff。",
    auth: true, response: browser.browserStatusResponse,
  },
  {
    operationId: "createBrowserViewerTicket",
    method: "post", path: "/api/browser/viewer-ticket", tag: "浏览器", summary: "换取一次性浏览器操控页启动 ticket",
    hint:
      "必须携带现有 Bearer token。返回的 launchPath 是同源一次性路径，10 分钟有效；用当前服务地址直接 GET 打开，" +
      "服务端签发 HttpOnly 会话 cookie 后 303 到 /browser。浏览器功能关闭返回 503 BROWSER_DISABLED。不要把长期 token 放进 URL。",
    auth: true, response: browser.browserViewerTicketResponse,
    errorResponses: {
      503: { description: "浏览器已关闭（BROWSER_DISABLED）", schema: errorResponse },
    },
  },
  {
    operationId: "launchBrowserViewer",
    method: "get", path: "/browser/launch", tag: "浏览器", summary: "消费一次性 ticket（或固定凭据）并进入浏览器操控页",
    hint:
      "URL query 携带 POST /api/browser/viewer-ticket 返回的 ticket；有效时签发 HttpOnly 会话 cookie" +
      "（SameSite=Strict，Path=/，Max-Age=3600，HTTPS 直连带 Secure，仅授权 /api/browser/* 路由不含 viewer-ticket）并 303 到 /browser 操控页。" +
      "配置 tools.browser.viewerTicket 后，/browser/launch?ticket=<配置值> 成为可重复使用、永不过期的固定启动链接，" +
      "适合书签与多设备收藏（局域网便利凭据，不建议暴露到公网）。" +
      "ticket 无效、过期或重放返回 401；浏览器关闭返回 503。该端点不用 Bearer 鉴权，凭 ticket 自身把关。",
    auth: false, response: browser.browserLaunchResponse,
    successStatus: 303,
    query: browser.browserLaunchQuerySchema,
    errorResponses: {
      401: { description: "ticket 无效、已过期或已被使用", schema: errorResponse },
      503: { description: "浏览器已关闭（BROWSER_DISABLED）", schema: errorResponse },
    },
  },
  {
    operationId: "getBrowserViewerPage",
    method: "get", path: "/browser", tag: "浏览器", summary: "打开真实浏览器操控页",
    hint: "免鉴权 HTML 页面（面向手机人工接管：顶部展示原因、底部提供输入和交回操作，更多操作默认收起）。视口是服务端全局状态，默认桌面 1280×800；操控页不修改它，需要调整时走 PUT /api/browser/viewport 或 WS viewport 消息（Agent/自动化入口）。支持通过 /browser/launch 会话 cookie、无 AccessKey 静默登录或手动输入 AccessKey 调用 POST /api/session 获取 Session Token（清空输入框并移除 URL 中的 accessKey/key）。连接 /ws/browser 实时接收 JPEG 帧流、原生中文输入、实时文件上传下载以及人工接管确认。",
    auth: false, response: browser.browserViewerPageResponse, responseContentType: "text/html",
  },
  {
    operationId: "updateBrowserViewport",
    method: "put", path: "/api/browser/viewport", tag: "浏览器", summary: "切换共享真实浏览器的视口尺寸与触控模式",
    hint: "支持 desktop（默认 1280×800）、mobile（默认 390×720，启用触控模拟）或 custom（指定 320–2560 宽高）。修改后会同步更新所有标签视口、重启活跃 screencast 推流并广播 viewport 与 browser_updated 事件。",
    auth: true, request: browser.browserViewportUpdateSchema, response: browser.browserViewportResponse,
    errorResponses: {
      400: { description: "视口预设、尺寸范围或参数非法", schema: errorResponse },
    },
  },
  {
    operationId: "resolveBrowserHandoff",
    method: "delete", path: "/api/browser/handoff", tag: "浏览器", summary: "解除当前浏览器人工接管等待状态",
    hint: "用户在 /browser 手动完成登录、扫码或验证码后调用，幂等清除当前 handoff 状态并广播给 WS 与 /api/events 订阅者。",
    auth: true, response: browser.browserOkResponse,
  },
  {
    operationId: "listBrowserTabs",
    method: "get", path: "/api/browser/tabs", tag: "浏览器", summary: "列出真实浏览器标签",
    hint: "附着模式为唯一模式：首次调用按 tools.browser.cdpUrl 懒附着外部以普通方式启动的 Chrome（可用 scripts/attach-browser-chrome.sh 拉起）；未配置或 Chrome 未运行返回 BROWSER_UNAVAILABLE（503）。返回全局标签列表；只有 active=true 的标签会推送帧。",
    auth: true, response: browser.browserTabsResponse,
  },
  {
    operationId: "createBrowserTab",
    method: "post", path: "/api/browser/tabs", tag: "浏览器", summary: "新建浏览器标签",
    hint: "可传初始 HTTP(S) URL；省略时打开 about:blank。私网目标默认被拒绝，需 tools.browser.allowPrivateTargets=true 才允许本机联调。",
    auth: true, request: browser.createBrowserTabSchema, response: browser.browserTab,
  },
  {
    operationId: "closeBrowserTab",
    method: "delete", path: "/api/browser/tabs/:tabId", tag: "浏览器", summary: "关闭浏览器标签",
    hint: "关闭指定标签；若关闭激活标签，剩余第一个标签会成为新的激活标签。若关闭的标签正在人工接管中，同时清除 handoff。标签不存在返回 404。",
    auth: true, response: browser.browserTabsResponse,
  },
  {
    operationId: "activateBrowserTab",
    method: "post", path: "/api/browser/tabs/:tabId/activate", tag: "浏览器", summary: "激活浏览器标签",
    hint: "全局只允许一个 active 标签。切换后旧标签停止 screencast，新标签在存在 WS 订阅者时重启 screencast。",
    auth: true, response: browser.browserTab,
  },
  {
    operationId: "navigateBrowserTab",
    method: "post", path: "/api/browser/tabs/:tabId/navigation", tag: "浏览器", summary: "导航、后退、前进或刷新",
    hint: "action=navigate 必须带 HTTP(S) url；back/forward/reload 不带 url。返回最新标签状态，页面标题和内容都是不可信外部数据。",
    auth: true, request: browser.browserNavigationSchema, response: browser.browserTab,
  },
  {
    operationId: "createBrowserWebSocketTicket",
    method: "post", path: "/api/browser/ws-ticket", tag: "浏览器", summary: "换取一次性浏览器 WS ticket",
    hint: "必须携带现有 Bearer token（或有效的 /browser/launch 浏览器会话 cookie）。返回的 ticket 10 分钟过期且只能使用一次；WS 地址为 /ws/browser?ticket=...。完整二进制帧、ready/tabs/viewport/files/handoff/error、输入与 ack 协议见 OpenAPI 顶层 x-websocket-contracts.browser，OpenAPI 不把 WebSocket 伪装成普通 HTTP operation。",
    auth: true, response: browser.browserTicketResponse,
  },
  {
    operationId: "listBrowserFiles",
    method: "get", path: "/api/browser/files", tag: "浏览器",
    summary: "列出待上传 filechooser 与持久下载记录",
    hint:
      "必须携带现有 Bearer token（或有效的浏览器会话 cookie）。uploads 只来自真实页面的 filechooser 事件，每页最多一个当前 chooser；页面主导航、关闭或出现新 chooser 后旧项失效。" +
      "downloads 来自 Playwright download 事件并持久化在 DATA_DIR/runtime/browser/downloads，普通模型文件工具无法读取。" +
      "完成下载在重启后可读；中断下载标记 failed，不自动重新下载。读取损坏持久数据返回受控 500，不能当作空列表。" +
      "该 GET 不会因为下载目录为空而启动 Chrome。",
    auth: true, response: browser.browserFilesResponse,
    errorResponses: {
      500: { description: "下载持久数据损坏或浏览器文件存储不可用；错误已脱敏", schema: errorResponse },
    },
  },
  {
    operationId: "uploadBrowserFiles",
    method: "post", path: "/api/browser/uploads/:uploadId", tag: "浏览器",
    summary: "把用户明确选择的本地文件写入当前页面 filechooser",
    hint:
      "只接受 GET /api/browser/files 或 WS files 推送返回的有效 uploadId。客户端必须在 Files 面板让用户选择本地文件并点击 Upload 后才能调用；服务端只使用请求中的内存 Base64 字节调用 Playwright fileChooser.setFiles，不读取服务端路径或 workspace。" +
      "单选 chooser 必须恰好 1 个文件；多选允许 1 到 4 个；原始字节合计最多 8MiB。contentBase64 必须是严格 Base64 且无 data: 前缀；name 只允许 ASCII 字母、数字、点、下划线和连字符，不能以点开头或包含路径；空 mimeType 使用 application/octet-stream。" +
      "该精确 POST 路径的 JSON 请求体上限为 12MiB；请求体或原始总字节超限返回 413。缺失、已过期、页面关闭或主导航后的 chooser 返回 404；文件数量等非法输入返回 400。成功会消费该一次性 chooser，不新增聊天工具或文件审批旁路。",
    auth: true, request: browser.browserUploadRequest, response: browser.browserOkResponse,
    errorResponses: {
      400: { description: "文件名、Base64、MIME 或文件数量非法", schema: errorResponse },
      404: { description: "chooser 不存在、已过期、页面已关闭或已主导航", schema: errorResponse },
      413: { description: "文件原始字节合计超过 8MiB，或 JSON 请求体超过 12MiB", schema: errorResponse },
      500: { description: "浏览器或文件存储操作失败；错误已脱敏", schema: errorResponse },
    },
  },
  {
    operationId: "cancelBrowserUpload",
    method: "delete", path: "/api/browser/uploads/:uploadId", tag: "浏览器",
    summary: "取消待上传 filechooser",
    hint:
      "只删除当前 uploadId 的待处理记录，不使用 setFiles([]) 清空页面已有文件选择。" +
      "缺失或已失效返回 404；不会关闭页面、导航或影响其他标签。",
    auth: true, response: browser.browserOkResponse,
    errorResponses: {
      404: { description: "chooser 不存在或已失效", schema: errorResponse },
    },
  },
  {
    operationId: "getBrowserDownloadContent",
    method: "get", path: "/api/browser/downloads/:downloadId/content", tag: "浏览器",
    summary: "读取已完成浏览器下载内容",
    hint:
      "返回持久化下载的 name、mimeType 与严格 Base64 contentBase64，不返回服务端路径。" +
      "仅 completed 可读；downloading 或 failed 返回 409，缺失返回 404。损坏持久数据返回受控 500，不能假装空内容。",
    auth: true, response: browser.browserDownloadContentResponse,
    errorResponses: {
      404: { description: "下载记录不存在", schema: errorResponse },
      409: { description: "下载尚未完成或已失败", schema: errorResponse },
      500: { description: "下载持久数据损坏或读取失败；错误已脱敏", schema: errorResponse },
    },
  },
  {
    operationId: "deleteBrowserDownload",
    method: "delete", path: "/api/browser/downloads/:downloadId", tag: "浏览器",
    summary: "删除浏览器自有下载",
    hint:
      "只删除 DATA_DIR/runtime/browser/downloads 中该 UUID 目录。进行中的下载会先 cancel；异步完成不能复活已删除记录。" +
      "缺失返回 404；删除后 content 与列表记录均不可再读取。",
    auth: true, response: browser.browserOkResponse,
    errorResponses: {
      400: { description: "downloadId 不是合法 UUID", schema: errorResponse },
      404: { description: "下载记录不存在", schema: errorResponse },
      500: { description: "下载目录不是安全的浏览器自有存储；错误已脱敏", schema: errorResponse },
    },
  },
];
