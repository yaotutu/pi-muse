/**
 * 服务端自带真实浏览器操控页（唯一页面 /browser）：
 * 面向手机人工接管，保留触控手势和原生输入。
 * 视口是服务端全局状态（默认桌面 1280×800），本页面只读展示、从不修改；
 * 需要调整视口时走 PUT /api/browser/viewport 或 WS viewport 消息（Agent/自动化入口）。
 */

export const createBrowserViewerPage = (): string => `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover, interactive-widget=resizes-content">
  <link rel="icon" href="/favicon.ico" />
  <title>浏览器接管 · Pi Muse</title>
  <style>
        :root {
          color-scheme: light;
          --bg: #f4f4f5;
          --surface: #ffffff;
          --surface-2: #fafaf9;
          --surface-3: #f1f1ef;
          --line: #e7e5e4;
          --line-strong: #d6d3d1;
          --text: #1c1917;
          --text-2: #44403c;
          --muted: #79716e;
          --accent: #2563eb;
          --accent-soft: #eff4ff;
          --accent-line: #bfdbfe;
          --ok: #059669;
          --ok-soft: #ecfdf5;
          --ok-line: #a7f3d0;
          --warn: #b45309;
          --warn-soft: #fffbeb;
          --warn-line: #fde68a;
          --danger: #dc2626;
          --stage-bg: #e7e7e4;
          --radius: 12px;
          --radius-lg: 18px;
          --shadow-1: 0 1px 2px rgba(28, 25, 23, .07);
          --shadow-2: 0 12px 32px rgba(28, 25, 23, .13);
        }
        * { box-sizing: border-box; }
        [hidden] { display: none !important; }
        html, body {
          margin: 0;
          height: 100%;
          width: 100%;
          overflow: hidden;
          background: var(--bg);
          color: var(--text);
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
          -webkit-tap-highlight-color: transparent;
          -webkit-font-smoothing: antialiased;
        }
        body {
          position: relative;
          display: flex;
          flex-direction: column;
          height: 100vh;
          height: 100dvh;
          padding-top: env(safe-area-inset-top);
          padding-left: env(safe-area-inset-left);
          padding-right: env(safe-area-inset-right);
        }
        button, input {
          font: inherit;
          font-size: 13px;
          color: var(--text);
          border: 1px solid var(--line);
          background: var(--surface);
          border-radius: 10px;
          padding: 0 10px;
          min-height: 34px;
          transition: background 120ms ease, border-color 120ms ease, color 120ms ease, transform 120ms ease;
        }
        input { padding: 0 12px; }
        button {
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 5px;
          font-weight: 500;
          box-shadow: var(--shadow-1);
          white-space: nowrap;
        }
        button:hover:not(:disabled) { background: var(--surface-3); border-color: var(--line-strong); }
        button:active:not(:disabled) { transform: translateY(1px); }
        button:disabled { cursor: not-allowed; opacity: .45; box-shadow: none; }
        button:focus-visible, input:focus-visible {
          outline: 2px solid var(--accent);
          outline-offset: 1px;
        }
        .icon-btn {
          width: 36px;
          min-width: 36px;
          padding: 0;
          font-size: 15px;
          line-height: 1;
          color: var(--text-2);
          background: var(--surface);
        }
        .icon-btn.ghost { background: transparent; border-color: transparent; box-shadow: none; color: var(--muted); }
        .icon-btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
        .icon-btn.primary:hover:not(:disabled) { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }
        .chip-btn {
          min-height: 32px;
          border-radius: 999px;
          padding: 0 11px;
          color: var(--text-2);
          font-size: 12px;
        }
        .chip-btn.active {
          background: var(--accent-soft);
          border-color: var(--accent-line);
          color: var(--accent);
        }
        /* 接管操作在底部；更多面板不占用画面布局。 */
        .handoff-bar {
          display: flex;
          align-items: center;
          justify-content: flex-end;
          gap: 8px;
          flex-shrink: 0;
          background: var(--surface);
          border-top: 1px solid var(--line);
          padding: 8px 12px calc(8px + env(safe-area-inset-bottom));
        }
        .handoff-bar button { min-height: 44px; padding-inline: 14px; }
        .handoff-bar #handoffDone { flex: 1; max-width: 220px; }
        .tool-drawer {
          position: absolute;
          z-index: 25;
          right: max(8px, env(safe-area-inset-right));
          bottom: calc(64px + env(safe-area-inset-bottom));
          width: min(calc(100% - 16px), 380px);
          max-height: min(65%, 480px);
          display: flex;
          flex-direction: column;
          gap: 12px;
          padding: 14px;
          background: var(--surface);
          border: 1px solid var(--line);
          border-radius: var(--radius-lg);
          box-shadow: var(--shadow-2);
          overflow: auto;
        }
        .drawer-backdrop { position: absolute; inset: 0; z-index: 24; background: rgba(28, 25, 23, .28); }
        .handoff-heading { margin: 0 0 3px; font-size: 12px; font-weight: 700; }
        .handoff-reason { max-height: 20vh; overflow: auto; }
        .native-input-bar:not([hidden]) + .handoff-bar { display: none; }
        .drawer-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
        .drawer-head h2 { margin: 0; font-size: 15px; font-weight: 700; color: var(--accent); }
        .drawer-nav { display: flex; gap: 6px; }
        .drawer-nav .icon-btn { flex: 1; }
        .drawer-actions { display: flex; flex-wrap: wrap; gap: 6px; }
        .drawer-actions .chip-btn { flex: 1 1 calc(50% - 3px); }
        .drawer-section { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
        .drawer-tabs-label { font-size: 12px; font-weight: 600; color: var(--muted); }
        .drawer-tabs-list { display: flex; flex-direction: column; gap: 8px; overflow-y: auto; }
        .drawer-tab {
          display: flex;
          align-items: center;
          gap: 8px;
          min-height: 46px;
          padding: 8px 10px;
          border: 1px solid var(--line);
          border-radius: var(--radius);
          background: var(--surface-2);
          color: var(--muted);
        }
        .drawer-tab.active { border-color: var(--accent-line); background: var(--accent-soft); color: var(--text); }
        .drawer-tab-title {
          flex: 1;
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          text-align: left;
          border: 0;
          background: transparent;
          box-shadow: none;
          padding: 0;
          font-size: 13px;
          color: inherit;
        }
        .omnibox {
          /* 抽屉是纵向 flex 容器：禁止生长，避免地址栏被拉高成椭圆。 */
          flex: 0 0 auto;
          width: 100%;
          min-width: 0;
          display: flex;
          align-items: center;
          gap: 6px;
          height: 38px;
          padding: 0 6px 0 10px;
          background: var(--surface-2);
          border: 1px solid var(--line);
          border-radius: 999px;
          transition: border-color 140ms ease, box-shadow 140ms ease, background 140ms ease;
        }
        .omnibox:focus-within {
          background: var(--surface);
          border-color: var(--accent-line);
          box-shadow: 0 0 0 3px rgba(37, 99, 235, .12);
        }
        .omnibox-icon { font-size: 12px; color: var(--muted); flex-shrink: 0; }
        .omnibox input {
          flex: 1;
          min-width: 0;
          height: 100%;
          min-height: 0;
          border: 0;
          background: transparent;
          padding: 0;
          font-size: 13px;
          box-shadow: none;
        }
        .omnibox input:focus-visible { outline: none; }
        .omnibox input::placeholder { color: var(--muted); }

        /* ---- 横幅 ---- */
        .banner {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 10px 12px;
          font-size: 13px;
          border-bottom: 1px solid var(--line);
          flex-shrink: 0;
        }
        .banner[hidden] { display: none; }
        .banner-handoff {
          background: var(--warn-soft);
          border-bottom-color: var(--warn-line);
          color: #78350f;
        }
        .banner-upload {
          background: var(--ok-soft);
          border-bottom-color: var(--ok-line);
          color: #065f46;
        }
        .banner-text { min-width: 0; flex: 1; overflow-wrap: anywhere; }
        .banner-btn-ok {
          border-color: var(--accent);
          background: var(--accent);
          color: #fff;
          font-weight: 600;
          min-height: 32px;
        }
        .banner-btn-ok:hover:not(:disabled) { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }

        /* ---- 文件面板 ---- */
        .files-panel {
          border-bottom: 1px solid var(--line);
          background: var(--surface);
          padding: 12px;
          max-height: 38vh;
          overflow-y: auto;
          flex-shrink: 0;
        }
        .files-panel[hidden] { display: none; }
        .files-head, .file-row, .file-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
        .files-head { justify-content: space-between; margin-bottom: 4px; }
        .files-head h2 { margin: 0; font-size: 13px; font-weight: 600; }
        .file-row {
          padding: 10px 0;
          border-top: 1px solid var(--line);
          overflow-wrap: anywhere;
        }
        .file-detail { flex: 1 1 200px; min-width: 0; color: var(--text-2); font-size: 12.5px; }
        .file-actions { flex: 1 1 240px; }
        .file-actions input { flex: 1 1 160px; min-width: 0; }
        .files-status { min-height: 18px; color: var(--muted); font-size: 12px; margin: 4px 0; }

        /* ---- 画面舞台 ---- */
        .stage {
          position: relative;
          flex: 1;
          min-height: 0;
          overflow: hidden;
          background: var(--stage-bg);
          touch-action: none;
          user-select: none;
          -webkit-user-select: none;
        }
        .viewport-wrap {
          position: absolute;
          inset: 0;
          transform-origin: 0 0;
          will-change: transform;
        }
        .page-frame {
          position: absolute;
          left: 0;
          top: 0;
          width: 0;
          height: 0;
          border-radius: 10px;
          box-shadow: 0 0 0 1px rgba(28, 25, 23, .1), 0 18px 40px rgba(28, 25, 23, .18);
          pointer-events: none;
          opacity: 0;
          transition: opacity 180ms ease;
        }
        canvas, #keyboard {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
        }
        canvas { object-fit: contain; background: transparent; display: block; pointer-events: none; }
        #keyboard {
          opacity: 0;
          color: transparent;
          caret-color: transparent;
          background: transparent;
          border: 0;
          resize: none;
          touch-action: none;
          z-index: 2;
        }
        .status-chip {
          position: absolute;
          left: 12px;
          bottom: 12px;
          z-index: 3;
          display: flex;
          align-items: center;
          gap: 7px;
          padding: 6px 11px;
          border-radius: 999px;
          background: rgba(255, 255, 255, .92);
          border: 1px solid var(--line);
          box-shadow: var(--shadow-1);
          color: var(--text-2);
          font-size: 11.5px;
          pointer-events: none;
          backdrop-filter: blur(8px);
        }
        .status-chip .dot {
          width: 7px;
          height: 7px;
          border-radius: 999px;
          background: var(--muted);
          flex-shrink: 0;
        }
        .status-chip .dot.live { background: var(--ok); box-shadow: 0 0 0 3px rgba(5, 150, 105, .18); }
        .status-chip .dot.busy { background: var(--warn); box-shadow: 0 0 0 3px rgba(180, 83, 9, .18); }
        .status-chip .dot.error { background: var(--danger); box-shadow: 0 0 0 3px rgba(220, 38, 38, .16); }
        .status-chip .meta { color: var(--muted); }
        .status-chip .meta + .meta::before { content: "·"; margin-right: 6px; }
        .stage-overlay {
          position: absolute;
          inset: 0;
          z-index: 3;
          display: grid;
          place-items: center;
          padding: 24px;
          pointer-events: none;
        }
        .stage-overlay[hidden] { display: none; }
        .overlay-card {
          pointer-events: auto;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 12px;
          max-width: 320px;
          padding: 22px 24px;
          border-radius: var(--radius-lg);
          background: rgba(255, 255, 255, .96);
          border: 1px solid var(--line);
          box-shadow: var(--shadow-2);
          text-align: center;
        }
        .overlay-card p { margin: 0; font-size: 13px; color: var(--muted); }
        .spinner {
          width: 26px;
          height: 26px;
          border-radius: 999px;
          border: 3px solid var(--line);
          border-top-color: var(--accent);
          animation: spin 900ms linear infinite;
        }
        .spinner[hidden] { display: none; }
        @keyframes spin { to { transform: rotate(360deg); } }
        .zoom-reset {
          position: absolute;
          right: 12px;
          bottom: 12px;
          z-index: 4;
          background: rgba(255, 255, 255, .95);
          border-color: var(--accent-line);
          color: var(--accent);
          font-size: 12px;
          min-height: 30px;
          border-radius: 999px;
          box-shadow: var(--shadow-1);
        }
        .zoom-reset[hidden] { display: none; }
        .tap-ripple {
          position: absolute;
          z-index: 4;
          width: 26px;
          height: 26px;
          margin: -13px 0 0 -13px;
          border-radius: 999px;
          border: 2px solid var(--accent);
          background: rgba(37, 99, 235, .2);
          pointer-events: none;
          opacity: 0;
          transition: transform 220ms ease-out, opacity 220ms ease-out;
        }

        /* ---- 原生输入条 ---- */
        .native-input-bar {
          display: flex;
          gap: 6px;
          align-items: center;
          flex-wrap: wrap;
          padding: 8px 10px;
          background: var(--surface);
          border-top: 1px solid var(--line);
          flex-shrink: 0;
        }
        .native-input-bar[hidden] { display: none; }
        .native-input-bar input { flex: 1 1 160px; min-width: 0; font-size: 16px; min-height: 38px; }
        .native-input-bar button { min-height: 38px; }

        .badge {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 16px;
          height: 16px;
          padding: 0 4px;
          border-radius: 999px;
          background: var(--accent);
          color: #fff;
          font-size: 10px;
          font-weight: 700;
        }
        .badge[hidden] { display: none; }

        /* ---- 登录 ---- */
        .login-modal {
          position: fixed;
          inset: 0;
          z-index: 40;
          background: rgba(244, 244, 245, .92);
          display: grid;
          place-items: center;
          padding: 20px;
          backdrop-filter: blur(6px);
        }
        .login-modal[hidden] { display: none; }
        .login-card {
          width: min(100%, 380px);
          background: var(--surface);
          border: 1px solid var(--line);
          border-radius: var(--radius-lg);
          padding: 22px;
          display: flex;
          flex-direction: column;
          gap: 10px;
          box-shadow: var(--shadow-2);
        }
        .login-card h1 { margin: 0; font-size: 17px; font-weight: 600; }
        .login-card p { margin: 0; font-size: 13px; color: var(--muted); }
        .login-form { display: flex; gap: 8px; }
        .login-form input { flex: 1; min-width: 0; font-size: 16px; min-height: 38px; }
        .login-error { color: var(--danger); font-size: 12px; min-height: 16px; }
  </style>
</head>
  <body>
    <div id="drawerBackdrop" class="drawer-backdrop" hidden></div>
    <aside id="toolDrawer" class="tool-drawer" aria-label="更多操作" hidden>
      <div class="drawer-head">
        <h2>更多操作</h2>
        <button id="drawerClose" class="icon-btn ghost" type="button" title="收起工具栏" aria-label="收起工具栏">&#10005;</button>
      </div>
      <div class="omnibox">
        <span id="secureMark" class="omnibox-icon" aria-hidden="true">&#128274;</span>
        <input id="address" type="url" placeholder="搜索或输入网址" spellcheck="false" autocomplete="off" enterkeyhint="go" />
        <button id="go" class="icon-btn primary" type="button" title="前往" aria-label="前往">&#8594;</button>
      </div>
      <div class="drawer-nav">
        <button id="back" class="icon-btn" type="button" title="后退" aria-label="后退">&#8592;</button>
        <button id="forward" class="icon-btn" type="button" title="前进" aria-label="前进">&#8594;</button>
        <button id="reload" class="icon-btn" type="button" title="刷新" aria-label="刷新">&#8635;</button>
        <button id="newTab" class="icon-btn" type="button" title="新建标签" aria-label="新建标签">&#65291;</button>
      </div>
      <div class="drawer-actions">
        <button id="gestureToggle" class="chip-btn" type="button" title="切换滚屏 / 拖动">&#8645; <span id="gestureLabel">滚屏</span></button>
        <button id="filesToggle" class="chip-btn" type="button" title="上传与下载">&#128206; 文件 <span id="filesBadge" class="badge" hidden>0</span></button>
      </div>
      <div class="drawer-section">
        <span class="drawer-tabs-label">标签页</span>
        <div id="tabsList" class="drawer-tabs-list"></div>
      </div>
    </aside>

    <section id="handoffBanner" class="banner banner-handoff" aria-live="polite" hidden>
      <div class="banner-text">
        <h1 class="handoff-heading">需要你接手</h1>
        <div id="handoffReason" class="handoff-reason"></div>
      </div>
    </section>

    <section id="uploadPrompt" class="banner banner-upload" hidden>
      <div id="uploadPromptText" class="banner-text">网页请求选择本地文件上传</div>
      <button id="uploadPromptOpen" class="banner-btn-ok" type="button">选择文件</button>
    </section>

    <section id="filesPanel" class="files-panel" hidden>
      <div class="files-head">
        <h2>浏览器文件</h2>
        <div><button id="filesRefresh" type="button">刷新</button> <button id="filesClose" type="button">关闭</button></div>
      </div>
      <div id="filesStatus" class="files-status" role="status"></div>
      <div id="uploads"></div>
      <div id="downloads"></div>
    </section>

    <main id="stage" class="stage">
      <div id="viewportWrap" class="viewport-wrap">
        <div id="pageFrame" class="page-frame"></div>
        <canvas id="canvas" width="1280" height="800"></canvas>
      </div>
      <textarea id="keyboard" spellcheck="false" autocomplete="off" aria-hidden="true"></textarea>
      <div id="tapRipple" class="tap-ripple"></div>
      <button id="zoomReset" class="zoom-reset" type="button" hidden>重置缩放</button>
      <div id="empty" class="stage-overlay">
        <div class="overlay-card">
          <div id="emptySpinner" class="spinner"></div>
          <p id="emptyText">正在连接真实浏览器…</p>
          <button id="reconnect" type="button" hidden>重新连接</button>
        </div>
      </div>
      <div class="status-chip">
        <span id="connDot" class="dot"></span>
        <span id="status">未连接</span>
        <span id="frameMeta" class="meta"></span>
      </div>
    </main>

    <section id="nativeInputBar" class="native-input-bar" hidden>
      <input id="textInput" type="text" placeholder="输入中文 / 英文 / 粘贴内容…" autocomplete="off" enterkeyhint="send" />
      <button id="textSend" class="banner-btn-ok" type="button">发送</button>
      <button id="keyEnter" type="button">Enter</button>
      <button id="keyBackspace" type="button">&#9003;</button>
      <button id="keyTab" type="button">Tab</button>
      <button id="keyEsc" type="button">Esc</button>
      <button id="inputClose" type="button">收起键盘</button>
    </section>

    <footer class="handoff-bar" aria-label="接管操作">
      <button id="inputToggle" type="button" aria-controls="nativeInputBar">输入</button>
      <button id="toolHandle" type="button" aria-controls="toolDrawer" aria-expanded="false">更多</button>
      <button id="handoffDone" class="banner-btn-ok" type="button" hidden>我已完成</button>
    </footer>

    <div id="loginModal" class="login-modal" hidden>
      <div class="login-card">
        <h1>Pi Muse 真实浏览器</h1>
        <p>输入服务端访问密钥（AccessKey）以连接实时浏览器。</p>
        <form id="login" class="login-form">
          <input id="accessKey" type="password" placeholder="Workspace access key" autocomplete="current-password" />
          <button id="loginSubmit" type="submit">登录</button>
        </form>
        <div id="loginError" class="login-error" role="alert"></div>
      </div>
    </div>


<script>
(() => {
  const $ = (id) => document.getElementById(id);
  // 旧分享链接中的密钥绝不读取；尽早从地址栏和浏览器历史当前条目移除。
  const url = new URL(location.href);
  if (url.searchParams.has("accessKey") || url.searchParams.has("key")) {
    url.searchParams.delete("accessKey"); url.searchParams.delete("key");
    history.replaceState(history.state, "", url.pathname + url.search + url.hash);
  }
  const state = {
    token: sessionStorage.getItem("pi-muse-browser-token") || "",
    authed: false,
    tabs: [],
    activeTabId: null,
    tabsVersion: 0,
    viewport: { preset: "desktop", width: 1280, height: 800, mobile: false },
    handoff: null,
    completingHandoff: false,
    frame: null,
    socket: null,
    connected: false,
    connectionId: 0,
    connecting: false,
    connectionError: "",
    composing: false,
    pressedPointer: null,
    heldKeys: new Set(),
    lastMove: 0,
    lastPointer: null,
    frameId: 0,
    gestureMode: "scroll",
    zoom: { scale: 1, tx: 0, ty: 0 },
    filesOpen: false,
    files: { uploads: [], downloads: [] },
    fileReadId: 0,
    fileLoading: false,
    selections: new Map(),
    fileWrites: new Set(),
    uploadRows: new Map(),
    uploadHeading: null,
    uploadEmpty: null,
  };
  const activeTouches = new Map();
  let touchTrack = null;
  let pinchStart = null;
  let rippleTimer = null;

  // 状态胶囊：连接态用色点表达，主文案保持人类可读，帧号等调试信息放在右侧次要文案里。
  const setStatus = (value, mode = "") => {
    $("status").textContent = value;
    const dot = $("connDot");
    dot.className = "dot" + (mode ? " " + mode : "");
  };
  const setFrameMeta = (value) => { $("frameMeta").textContent = value; };
  const setLoginVisible = (visible, err = "") => {
    $("loginModal").hidden = !visible;
    $("loginError").textContent = err;
  };

  const setDrawer = (open) => {
    const restoreFocus = !open && !$("toolDrawer").hidden;
    $("toolDrawer").hidden = !open;
    $("drawerBackdrop").hidden = !open;
    $("toolHandle").setAttribute("aria-expanded", String(open));
    if (open) $("drawerClose").focus();
    else if (restoreFocus) $("toolHandle").focus();
  };
  const closeDrawer = () => setDrawer(false);

  // 地址栏前的安全标记随协议变化，避免用户误以为明文地址也是安全连接。
  const updateSecureMark = () => {
    const value = ($("address").value || "").trim();
    const secure = value.toLowerCase().startsWith("https://");
    $("secureMark").textContent = secure ? "🔒" : "🌐";
    $("secureMark").title = secure ? "HTTPS 加密连接" : "非加密连接";
  };

  const applyZoom = (nextScale, nextTx, nextTy) => {
    const scale = Math.max(1, Math.min(4, nextScale));
    const tx = scale <= 1.01 ? 0 : nextTx;
    const ty = scale <= 1.01 ? 0 : nextTy;
    state.zoom = { scale: scale <= 1.01 ? 1 : scale, tx, ty };
    $("viewportWrap").style.transform = "translate(" + state.zoom.tx + "px, " + state.zoom.ty + "px) scale(" + state.zoom.scale + ")";
    $("zoomReset").hidden = state.zoom.scale <= 1.01;
    layoutPageFrame();
  };
  const resetZoom = () => applyZoom(1, 0, 0);

  const updateFileBadges = () => {
    const pendingUploads = state.files?.uploads?.length || 0;
    const badge = $("filesBadge");
    badge.textContent = String(pendingUploads);
    badge.hidden = pendingUploads === 0;
    $("uploadPrompt").hidden = !(state.connected && pendingUploads > 0 && !state.filesOpen);
  };

  const updateHandoffBanner = () => {
    const active = Boolean(state.handoff);
    $("handoffBanner").hidden = !active;
    $("handoffReason").textContent = state.handoff?.reason || "";
    $("handoffDone").hidden = !active;
    $("handoffDone").disabled = state.completingHandoff || !state.connected || !active || state.handoff.tabId !== state.activeTabId;
  };

  const updateControls = () => {
    const ready = state.connected && state.socket?.readyState === WebSocket.OPEN;
    for (const id of [
      "back", "forward", "reload", "go", "newTab", "address", "keyboard",
      "inputToggle", "filesToggle", "gestureToggle",
      "textInput", "textSend", "keyEnter", "keyBackspace", "keyTab", "keyEsc",
    ]) {
      const el = $(id);
      if (el) el.disabled = !ready;
    }
    $("reconnect").hidden = ready || state.connecting || !state.authed;
    $("gestureLabel").textContent = state.gestureMode === "drag" ? "拖动" : "滚屏";
    $("gestureToggle").className = "chip-btn" + (state.gestureMode === "drag" ? " active" : "");
    // 加载态用旋转指示 + 文案表达，不再用纯文字调试串。
    const waiting = !state.authed && !state.token
      ? "需要访问密钥才能连接真实浏览器"
      : ready
        ? (state.tabs.length ? "" : "真实浏览器已连接，暂无标签页")
        : state.connectionError || "正在连接真实浏览器…";
    const emptyEl = $("empty");
    emptyEl.hidden = ready && state.tabs.length > 0;
    $("emptySpinner").hidden = ready || Boolean(state.connectionError) || !state.authed && !state.token;
    $("emptyText").textContent = waiting;
    updateFileBadges();
    updateHandoffBanner();
  };

  const clearFrame = () => {
    state.frame = null;
    state.frameId++;
    $("canvas").getContext("2d").clearRect(0, 0, $("canvas").width, $("canvas").height);
    $("pageFrame").style.opacity = "0";
    setFrameMeta("");
  };

  // 画面按 contain 缩放后真实占用的区域，用描边卡片表现“正在看的网页”。
  const layoutPageFrame = () => {
    const frameEl = $("pageFrame");
    const canvas = $("canvas");
    if (!frameEl || !canvas) return;
    const boxWidth = canvas.clientWidth || 0;
    const boxHeight = canvas.clientHeight || 0;
    const imageWidth = canvas.width || 0;
    const imageHeight = canvas.height || 0;
    if (!boxWidth || !boxHeight || !imageWidth || !imageHeight) { frameEl.style.opacity = "0"; return; }
    // object-fit: contain 会把画面按比例居中，两侧留白；描边必须贴合真实画面而不是整个画布。
    const scale = Math.min(boxWidth / imageWidth, boxHeight / imageHeight);
    const drawWidth = imageWidth * scale;
    const drawHeight = imageHeight * scale;
    frameEl.style.width = drawWidth + "px";
    frameEl.style.height = drawHeight + "px";
    frameEl.style.left = (boxWidth - drawWidth) / 2 + "px";
    frameEl.style.top = (boxHeight - drawHeight) / 2 + "px";
    frameEl.style.opacity = "1";
  };

  // 仅主动放弃当前连接或窗口失焦时释放输入；已断开的 socket 不宣称释放成功。
  const releaseHeldInput = () => {
    const socket = state.socket;
    if (state.connected && socket?.readyState === WebSocket.OPEN) {
      const pressed = state.pressedPointer;
      if (pressed) socket.send(JSON.stringify({ type: "pointer_up", ...pressed.point, button: pressed.button }));
      for (const key of [...state.heldKeys].reverse()) socket.send(JSON.stringify({ type: "key_up", key }));
    }
    state.pressedPointer = null; state.heldKeys.clear(); state.lastPointer = null;
    activeTouches.clear(); touchTrack = null; pinchStart = null;
  };

  let connectTimer;
  let retryTimer;
  let retryCount = 0;
  let ticketRequest;
  const disconnect = (message, releaseInput = false, mode = "error") => {
    clearTimeout(connectTimer);
    clearTimeout(retryTimer);
    ticketRequest?.abort();
    state.connecting = mode === "busy";
    state.connectionError = state.connecting ? "" : message;
    closeFiles();
    closeDrawer();
    if (releaseInput) releaseHeldInput();
    state.connectionId++;
    const socket = state.socket; state.socket = null; state.connected = false;
    if (socket) socket.close();
    state.pressedPointer = null; state.heldKeys.clear(); state.lastPointer = null; clearFrame();
    setStatus(message, mode);
    updateControls();
  };

  const api = async (path, options = {}) => {
    const headers = { ...(options.headers || {}) };
    if (state.token) headers.Authorization = "Bearer " + state.token;
    if (options.body) headers["Content-Type"] = "application/json";
    const response = await fetch(path, { credentials: "same-origin", ...options, headers });
    if (options.signal?.aborted) throw new Error("请求已取消");
    if (response.status === 401) {
      state.token = "";
      state.authed = false;
      sessionStorage.removeItem("pi-muse-browser-token");
      disconnect("Login required");
      setLoginVisible(true);
      throw new Error("unauthorized");
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || ("HTTP " + response.status));
    return body;
  };

  const fileStatus = (message) => { $("filesStatus").textContent = message; };
  const safeName = (name) => name.replace(/[^a-zA-Z0-9._-]/g, "-").replace(/^\\.+/, "") || "upload.bin";
  const fileLabel = (tabId) => {
    const tab = state.tabs.find((item) => item.id === tabId);
    return tab ? (tab.title || tab.url || tab.id) + " (" + tab.id + ")" : tabId;
  };
  const textNode = (tag, value, className) => {
    const node = document.createElement(tag); node.textContent = value;
    if (className) node.className = className;
    return node;
  };
  const action = (label, handler, disabled = false) => {
    const button = document.createElement("button"); button.type = "button";
    button.textContent = label; button.disabled = disabled; button.onclick = handler;
    return button;
  };
  const closeFiles = () => {
    state.filesOpen = false; state.fileReadId++; state.fileLoading = false;
    state.selections.clear(); state.uploadRows.clear(); state.uploadHeading = null; state.uploadEmpty = null;
    $("filesPanel").hidden = true;
    $("uploads").replaceChildren(); $("downloads").replaceChildren(); fileStatus("");
    updateFileBadges();
  };
  const readFileBase64 = async (file) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (let index = 0; index < bytes.length; index += 32768)
      binary += String.fromCharCode(...bytes.subarray(index, index + 32768));
    return btoa(binary);
  };
  const afterFileWrite = async (error) => {
    const refreshed = await refreshFiles(true);
    if (error && state.filesOpen) fileStatus(error.message + (refreshed ? " — list checked" : "; " + $("filesStatus").textContent));
  };
  const uploadFiles = async (upload) => {
    const files = state.selections.get(upload.id) || [];
    if (!files.length) { fileStatus("Choose a local file first"); return; }
    if (files.length > (upload.multiple ? 4 : 1) || files.reduce((sum, file) => sum + file.size, 0) > 8 * 1024 * 1024) {
      fileStatus("Choose at most " + (upload.multiple ? "4" : "1") + " files, 8 MiB total"); return;
    }
    const writeId = "upload:" + upload.id; if (state.fileWrites.has(writeId)) return;
    state.fileWrites.add(writeId); renderFiles();
    let error = null;
    try {
      const payload = await Promise.all(files.map(async (file) => ({ name: safeName(file.name), mimeType: file.type || "application/octet-stream", contentBase64: await readFileBase64(file) })));
      if (!state.filesOpen || !state.connected) return;
      await api("/api/browser/uploads/" + encodeURIComponent(upload.id), { method: "POST", body: JSON.stringify({ files: payload }) });
      state.selections.delete(upload.id);
    } catch (caught) { error = caught; }
    finally { state.fileWrites.delete(writeId); await afterFileWrite(error); }
  };
  const cancelUpload = async (upload) => {
    const writeId = "upload:" + upload.id; if (state.fileWrites.has(writeId)) return;
    state.fileWrites.add(writeId); renderFiles();
    let error = null;
    try { await api("/api/browser/uploads/" + encodeURIComponent(upload.id), { method: "DELETE" }); state.selections.delete(upload.id); }
    catch (caught) { error = caught; }
    finally { state.fileWrites.delete(writeId); await afterFileWrite(error); }
  };
  const saveDownload = async (download) => {
    if (download.status !== "completed" || !state.filesOpen) return;
    try {
      const content = await api("/api/browser/downloads/" + encodeURIComponent(download.id) + "/content");
      if (!state.filesOpen) return;
      const binary = atob(content.contentBase64);
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      const objectUrl = URL.createObjectURL(new Blob([bytes], { type: content.mimeType || "application/octet-stream" }));
      try {
        const anchor = document.createElement("a"); anchor.href = objectUrl; anchor.download = safeName(content.name);
        document.body.appendChild(anchor); anchor.click(); anchor.remove();
        fileStatus("Saved " + anchor.download);
      } finally { URL.revokeObjectURL(objectUrl); }
    } catch (error) { if (state.filesOpen) fileStatus(error.message || String(error)); }
  };
  const deleteDownload = async (download) => {
    if (!window.confirm("Delete browser download " + download.name + "?")) return;
    const writeId = "download:" + download.id; if (state.fileWrites.has(writeId)) return;
    state.fileWrites.add(writeId); renderFiles();
    let error = null;
    try { await api("/api/browser/downloads/" + encodeURIComponent(download.id), { method: "DELETE" }); }
    catch (caught) { error = caught; }
    finally { state.fileWrites.delete(writeId); await afterFileWrite(error); }
  };
  const renderFiles = () => {
    updateFileBadges();
    if (!state.filesOpen || !state.files) return;
    const { uploads, downloads } = state.files;
    for (const id of state.selections.keys()) if (!uploads.some((upload) => upload.id === id)) state.selections.delete(id);
    const uploadHost = $("uploads");
    if (!state.uploadHeading) { state.uploadHeading = textNode("h3", "待上传文件请求"); uploadHost.appendChild(state.uploadHeading); }
    // 实时推送只增量更新已有上传行；重挂 input 会中断仍打开的原生文件选择器。
    const presentIds = new Set(uploads.map((upload) => upload.id));
    for (const [id, entry] of state.uploadRows) {
      if (!presentIds.has(id)) { entry.row.remove(); state.uploadRows.delete(id); }
    }
    if (!uploads.length && !state.uploadEmpty) {
      state.uploadEmpty = textNode("p", "暂无待上传请求。请在网页中点击上传控件后再来选择本地文件。");
      uploadHost.appendChild(state.uploadEmpty);
    } else if (uploads.length && state.uploadEmpty) { state.uploadEmpty.remove(); state.uploadEmpty = null; }
    for (const upload of uploads) {
      let entry = state.uploadRows.get(upload.id);
      if (!entry) {
        const row = textNode("div", "", "file-row");
        const detail = textNode("div", "", "file-detail");
        const controls = textNode("div", "", "file-actions");
        const picker = document.createElement("input"); picker.type = "file"; picker.multiple = upload.multiple; picker.accept = upload.accept;
        const submit = action("Upload", () => uploadFiles(upload));
        const cancel = action("Cancel", () => cancelUpload(upload));
        picker.onchange = () => { state.selections.set(upload.id, Array.from(picker.files || [])); renderFiles(); };
        controls.append(picker, submit, cancel); row.append(detail, controls); uploadHost.appendChild(row);
        entry = { row, detail, picker, submit, cancel }; state.uploadRows.set(upload.id, entry);
      }
      const selected = state.selections.get(upload.id) || [];
      entry.detail.textContent = fileLabel(upload.tabId) + " · " + (upload.multiple ? "Multiple files" : "One file") + (upload.accept ? " · " + upload.accept : "") + (selected.length ? " · " + selected.map((file) => file.name + " (" + file.size + " bytes)").join(", ") : "");
      entry.picker.disabled = state.fileWrites.has("upload:" + upload.id);
      entry.submit.disabled = !selected.length || entry.picker.disabled;
      entry.cancel.disabled = entry.picker.disabled;
    }
    const downloadRows = [textNode("h3", "下载记录")];
    if (!downloads.length) downloadRows.push(textNode("p", "暂无下载"));
    for (const download of downloads) {
      const row = textNode("div", "", "file-row");
      row.appendChild(textNode("div", download.name + " · " + download.status + " · " + (download.bytes === null ? "size unknown" : download.bytes + " bytes") + (download.error ? " · " + download.error : ""), "file-detail"));
      const controls = textNode("div", "", "file-actions");
      if (download.status === "completed") controls.appendChild(action("Save", () => saveDownload(download)));
      controls.appendChild(action("Delete", () => deleteDownload(download), state.fileWrites.has("download:" + download.id)));
      row.appendChild(controls); downloadRows.push(row);
    }
    $("downloads").replaceChildren(...downloadRows);
  };
  const refreshFiles = async (force = false) => {
    if (!state.filesOpen || !state.connected || (state.fileLoading && !force)) return false;
    const readId = ++state.fileReadId; state.fileLoading = true;
    try {
      const files = await api("/api/browser/files");
      if (readId !== state.fileReadId || !state.filesOpen) return false;
      state.files = files; renderFiles(); fileStatus("Files updated"); return true;
    } catch (error) {
      if (readId === state.fileReadId && state.filesOpen) fileStatus("Unable to read files: " + (error.message || String(error)));
      return false;
    } finally { if (readId === state.fileReadId) state.fileLoading = false; }
  };
  const openFiles = () => {
    if (!state.connected) return;
    if (state.filesOpen) { closeFiles(); return; }
    state.filesOpen = true; $("filesPanel").hidden = false; renderFiles(); fileStatus("Loading files…");
    return refreshFiles(true);
  };
  $("filesToggle").onclick = () => { closeDrawer(); return openFiles(); };
  $("uploadPromptOpen").onclick = () => { if (!state.filesOpen) openFiles(); };
  $("filesClose").onclick = closeFiles;
  $("filesRefresh").onclick = () => refreshFiles(true);

  const activeTab = () => state.tabs.find((tab) => tab.id === state.activeTabId);
  const renderTabs = () => {
    $("tabsList").replaceChildren(...state.tabs.map((tab) => {
      const row = document.createElement("div");
      row.className = "drawer-tab" + (tab.id === state.activeTabId ? " active" : "");
      const titleBtn = document.createElement("button");
      titleBtn.type = "button";
      titleBtn.className = "drawer-tab-title";
      titleBtn.textContent = (tab.title || tab.url || tab.id).slice(0, 60);
      titleBtn.onclick = () => { closeDrawer(); activate(tab.id); };
      const close = document.createElement("button");
      close.type = "button"; close.textContent = "关闭"; close.className = "danger";
      close.onclick = (event) => { event.stopPropagation(); writeAndRefresh("/api/browser/tabs/" + tab.id, { method: "DELETE" }); };
      row.append(titleBtn, close);
      return row;
    }));
    const tab = activeTab();
    if (tab && document.activeElement !== $("address")) $("address").value = tab.url === "about:blank" ? "" : tab.url;
    updateSecureMark();
    updateControls();
  };
  const showError = (error) => setStatus(error.message || String(error), "error");
  const applyTabs = (tabs, activeTabId) => {
    const previous = state.activeTabId;
    state.tabs = tabs;
    state.activeTabId = activeTabId;
    if (previous !== activeTabId) { clearFrame(); resetZoom(); }
  };
  const refresh = async () => {
    const version = state.tabsVersion;
    const body = await api("/api/browser/tabs");
    // WS ready/tabs 比并发中的旧 GET 更权威，不能用迟到快照覆盖它。
    if (version !== state.tabsVersion) return;
    applyTabs(body.tabs, body.tabs.find((tab) => tab.active)?.id || null);
    renderTabs();
  };
  // 写请求即使网络失败也可能已执行：只读列表核对结果，绝不自动重发写请求。
  const writeAndRefresh = async (path, options) => {
    try { await api(path, options); } catch (error) { showError(error); }
    try { await refresh(); } catch (error) { showError(error); }
  };
  const activate = (tabId) => writeAndRefresh("/api/browser/tabs/" + tabId + "/activate", { method: "POST" });
  const navigation = async (actionName, targetUrl) => {
    closeDrawer();
    const tab = activeTab(); if (!tab) return;
    await writeAndRefresh("/api/browser/tabs/" + tab.id + "/navigation", {
      method: "POST",
      body: JSON.stringify(actionName === "navigate" ? { action: actionName, url: targetUrl } : { action: actionName }),
    });
  };
  const openInputBar = () => {
    closeDrawer();
    $("nativeInputBar").hidden = false;
    $("textInput").focus();
  };
  const closeInputBar = () => {
    $("nativeInputBar").hidden = true;
    $("textInput").value = "";
    $("inputToggle").focus();
  };
  const connectionFailed = (message) => {
    disconnect(message);
    if (state.authed && document.visibilityState !== "hidden" && retryCount < 3) {
      retryTimer = setTimeout(connect, 1000 * 2 ** retryCount++);
    }
  };
  const connect = async () => {
    disconnect("正在连接…", true, "busy");
    const connectionId = state.connectionId;
    ticketRequest = new AbortController();
    connectTimer = setTimeout(() => connectionFailed("连接超时，可以重新连接"), 10000);
    try {
      const { ticket } = await api("/api/browser/ws-ticket", { method: "POST", body: "{}", signal: ticketRequest.signal });
      if (connectionId !== state.connectionId) return;
      const protocol = location.protocol === "https:" ? "wss:" : "ws:";
      const socket = new WebSocket(protocol + "//" + location.host + "/ws/browser?ticket=" + encodeURIComponent(ticket));
      socket.binaryType = "arraybuffer";
      state.socket = socket;
      const current = () => state.socket === socket && state.connectionId === connectionId;
      socket.onopen = () => { if (current()) setStatus("正在同步浏览器…", "busy"); };
      socket.onclose = () => { if (current()) connectionFailed("连接已断开"); };
      socket.onerror = () => { if (current()) connectionFailed("连接失败"); };
      socket.onmessage = (event) => {
        if (!current()) return;
        if (typeof event.data === "string") {
          let message;
          try { message = JSON.parse(event.data); } catch { connectionFailed("浏览器消息格式错误"); return; }
          if (message.type === "ready" || message.type === "tabs") {
            if (!Array.isArray(message.tabs)) return;
            applyTabs(message.tabs, message.activeTabId);
            state.tabsVersion++;
            if (message.type === "ready") {
              clearTimeout(connectTimer);
              state.connecting = false;
              retryCount = 0;
              state.connected = true;
              if (message.viewport) state.viewport = message.viewport;
              if (message.files) state.files = message.files;
              state.handoff = message.handoff || null;
              // 视口是服务端全局状态（默认桌面 1280×800）：本页面只读展示，从不修改。
              setStatus("已连接", "live");
            }
            renderTabs();
            if (message.type === "ready" && state.filesOpen) renderFiles();
          } else if (message.type === "viewport" && message.viewport) {
            state.viewport = message.viewport;
            if (!state.frame || state.frame.width !== message.viewport.width || state.frame.height !== message.viewport.height) {
              clearFrame();
              resetZoom();
            }
            updateControls();
          } else if (message.type === "files") {
            state.files = { uploads: message.uploads || [], downloads: message.downloads || [] };
            renderFiles();
            updateControls();
          } else if (message.type === "handoff") {
            state.handoff = message.handoff || null;
            updateHandoffBanner();
          } else if (message.type === "error") {
            if (state.connecting) connectionFailed(message.error);
            else setStatus(message.error, "error");
          }
          return;
        }
        let metadata, bytes, metadataLength;
        try {
          bytes = new Uint8Array(event.data);
          if (bytes.byteLength < 5) throw new Error("short frame");
          metadataLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
          if (metadataLength > bytes.byteLength - 4) throw new Error("invalid metadata length");
          metadata = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + metadataLength)));
        } catch { disconnect("画面数据格式错误"); return; }
        // 收到帧立即回执（不等解码/绘制）：解码与网络传输并行，滚动时服务端
        // 不必等本端画完上一帧才补发下一帧，帧率不再被「回执环」卡死。
        // 绘制端始终只画最新帧（frameId 守卫），画面最终收敛到最新画面的语义不变。
        if (!current() || socket.readyState !== WebSocket.OPEN) return;
        socket.send(JSON.stringify({ type: "frame_ack", frameId: metadata.frameId, sessionId: metadata.sessionId }));
        // 非活跃标签的帧同样已在上方回执，释放服务端 pendingFrame，只是不绘制。
        if (!state.connected || metadata.tabId !== state.activeTabId) return;
        const frameId = ++state.frameId;
        const image = new Image();
        const imageUrl = URL.createObjectURL(new Blob([bytes.subarray(4 + metadataLength)], { type: "image/jpeg" }));
        image.onload = () => {
          URL.revokeObjectURL(imageUrl);
          if (!current()) return;
          if (state.connected && frameId === state.frameId && metadata.tabId === state.activeTabId) {
            const canvas = $("canvas"); canvas.width = image.width; canvas.height = image.height;
            canvas.getContext("2d").drawImage(image, 0, 0);
            state.frame = metadata;
            layoutPageFrame();
            const preset = state.viewport?.preset === "mobile" ? "手机" : "桌面";
            setStatus("已连接 · " + preset + " " + metadata.width + "×" + metadata.height, "live");
            setFrameMeta("帧 " + metadata.frameId);
          }
        };
        image.onerror = () => { URL.revokeObjectURL(imageUrl); if (current()) setStatus("画面解码失败", "error"); };
        image.src = imageUrl;
      };
    } catch (error) { if (connectionId === state.connectionId) connectionFailed(error.message || "连接失败"); }
  };

  const stageLocalPoint = (event) => {
    const stageEl = $("stage");
    if (typeof event.clientX === "number" && typeof event.clientY === "number" && typeof stageEl.getBoundingClientRect === "function") {
      const rect = stageEl.getBoundingClientRect();
      return { sx: event.clientX - rect.left, sy: event.clientY - rect.top, width: rect.width, height: rect.height };
    }
    const canvas = $("canvas");
    return { sx: event.offsetX, sy: event.offsetY, width: canvas.clientWidth, height: canvas.clientHeight };
  };

  const point = (event) => {
    const canvas = $("canvas"); const frame = state.frame; if (!state.connected || !frame) return null;
    const local = stageLocalPoint(event);
    const cw = canvas.clientWidth || local.width || frame.width;
    const ch = canvas.clientHeight || local.height || frame.height;
    const cx = (local.sx - state.zoom.tx) / state.zoom.scale;
    const cy = (local.sy - state.zoom.ty) / state.zoom.scale;
    // canvas 使用 object-fit: contain；输入坐标必须扣除留白与本地缩放后按显示比例换算。
    const scale = Math.min(cw / frame.width, ch / frame.height);
    const x = (cx - (cw - frame.width * scale) / 2) / scale;
    const y = (cy - (ch - frame.height * scale) / 2) / scale;
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > frame.width || y > frame.height) return null;
    return { x, y };
  };

  const showTapRipple = (event) => {
    const ripple = $("tapRipple");
    const local = stageLocalPoint(event);
    if (!Number.isFinite(local.sx) || !Number.isFinite(local.sy)) return;
    ripple.style.left = local.sx + "px";
    ripple.style.top = local.sy + "px";
    ripple.style.opacity = "1";
    ripple.style.transform = "scale(0.6)";
    if (rippleTimer) clearTimeout(rippleTimer);
    rippleTimer = setTimeout(() => {
      ripple.style.opacity = "0";
      ripple.style.transform = "scale(1.4)";
    }, 20);
  };

  const send = (message) => { if (state.connected && state.socket?.readyState === WebSocket.OPEN) state.socket.send(JSON.stringify(message)); };

  $("login").onsubmit = async (event) => {
    event.preventDefault();
    try {
      const response = await fetch("/api/session", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessKey: $("accessKey").value }),
      });
      const value = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(value.error || "Login failed");
      state.token = value.token;
      state.authed = true;
      sessionStorage.setItem("pi-muse-browser-token", value.token);
      $("accessKey").value = "";
      setLoginVisible(false);
      updateControls();
      await refresh(); await connect();
    } catch (error) { setLoginVisible(true, error.message || "Login failed"); }
  };

  $("newTab").onclick = () => writeAndRefresh("/api/browser/tabs", { method: "POST", body: "{}" });
  const reconnect = () => {
    if (!state.authed || document.visibilityState === "hidden") return;
    retryCount = 0;
    return connect();
  };
  $("reconnect").onclick = reconnect;
  // 锁屏后旧 WS 可能仍显示 OPEN，却收不到帧；回到前台必须换票重连。
  document.addEventListener?.("visibilitychange", () => {
    if (document.visibilityState === "visible") reconnect();
  });
  window.addEventListener?.("pageshow", (event) => {
    if (event.persisted && !state.connecting) reconnect();
  });
  window.addEventListener?.("online", () => {
    if (!state.connecting && !state.connected) reconnect();
  });
  $("toolHandle").onclick = () => setDrawer($("toolDrawer").hidden);
  $("drawerClose").onclick = closeDrawer;
  $("drawerBackdrop").onclick = closeDrawer;
  window.addEventListener?.("keydown", (event) => { if (event?.key === "Escape") closeDrawer(); });
  $("address").oninput = updateSecureMark;
  window.addEventListener?.("resize", () => {
    layoutPageFrame();
  });
  $("inputToggle").onclick = openInputBar;
  $("inputClose").onclick = closeInputBar;
  $("gestureToggle").onclick = () => {
    state.gestureMode = state.gestureMode === "scroll" ? "drag" : "scroll";
    updateControls();
  };
  $("zoomReset").onclick = resetZoom;
  $("handoffDone").onclick = async () => {
    const pending = state.handoff;
    if (!pending || $("handoffDone").disabled) return;
    state.completingHandoff = true;
    updateHandoffBanner();
    try {
      await api("/api/browser/handoff", { method: "DELETE" });
      if (state.handoff?.id === pending.id) state.handoff = null;
      setStatus("已交回 Agent", "live");
    } catch (error) {
      showError(error);
    } finally {
      state.completingHandoff = false;
      updateHandoffBanner();
    }
  };
  $("address").onkeydown = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      const value = $("address").value.trim();
      if (value) navigation("navigate", /^(https?:\\/\\/)/i.test(value) ? value : "https://" + value);
    }
  };
  $("go").onclick = () => $("address").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  $("back").onclick = () => navigation("back");
  $("forward").onclick = () => navigation("forward");
  $("reload").onclick = () => navigation("reload");

  const insertText = (value) => { for (let offset = 0; offset < value.length; offset += 2000) send({ type: "insert_text", text: value.slice(offset, offset + 2000) }); };
  const pressSingleKey = (k) => { send({ type: "key_down", key: k }); send({ type: "key_up", key: k }); };
  const sendNativeText = () => {
    const val = $("textInput").value;
    if (!val) return;
    insertText(val);
    $("textInput").value = "";
  };
  $("textSend").onclick = sendNativeText;
  $("textInput").onkeydown = (event) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      if ($("textInput").value) sendNativeText();
      else pressSingleKey("Enter");
    }
  };
  $("keyEnter").onclick = () => pressSingleKey("Enter");
  $("keyBackspace").onclick = () => pressSingleKey("Backspace");
  $("keyTab").onclick = () => pressSingleKey("Tab");
  $("keyEsc").onclick = () => pressSingleKey("Escape");

  const stage = $("keyboard");
  const button = (number) => ({ 0: "left", 1: "middle", 2: "right" })[number];
  const releasePointer = (event) => {
    const pressed = state.pressedPointer; if (!pressed || pressed.pointerId !== event.pointerId) return;
    const p = point(event) || state.lastPointer || pressed.point;
    send({ type: "pointer_up", ...p, button: pressed.button });
    state.pressedPointer = null; state.lastPointer = null;
  };

  const distanceBetween = (a, b) => Math.hypot(a.sx - b.sx, a.sy - b.sy);

  stage.onpointermove = (event) => {
    if (event.pointerType === "touch") {
      if (activeTouches.has(event.pointerId)) activeTouches.set(event.pointerId, stageLocalPoint(event));
      if (activeTouches.size === 2 && pinchStart) {
        const pts = [...activeTouches.values()];
        const dist = Math.max(10, distanceBetween(pts[0], pts[1]));
        const midX = (pts[0].sx + pts[1].sx) / 2;
        const midY = (pts[0].sy + pts[1].sy) / 2;
        const nextScale = Math.max(1, Math.min(4, pinchStart.scale * (dist / pinchStart.dist)));
        const ratio = nextScale / pinchStart.scale;
        const nextTx = midX - (pinchStart.midX - pinchStart.tx) * ratio;
        const nextTy = midY - (pinchStart.midY - pinchStart.ty) * ratio;
        applyZoom(nextScale, nextTx, nextTy);
        return;
      }
      if (touchTrack && touchTrack.pointerId === event.pointerId) {
        const local = stageLocalPoint(event);
        const dx = local.sx - touchTrack.lastX;
        const dy = local.sy - touchTrack.lastY;
        touchTrack.lastX = local.sx;
        touchTrack.lastY = local.sy;
        if (Math.hypot(local.sx - touchTrack.startX, local.sy - touchTrack.startY) > 8) touchTrack.moved = true;
        if (touchTrack.moved && (Math.abs(dx) > 0 || Math.abs(dy) > 0)) {
          const p = point(event);
          if (p) state.lastPointer = p;
          send({
            type: "wheel",
            ...(p || {}),
            deltaX: Math.max(-100000, Math.min(100000, -dx * 1.4)),
            deltaY: Math.max(-100000, Math.min(100000, -dy * 1.4)),
          });
        }
        return;
      }
      if (!state.pressedPointer || state.pressedPointer.pointerId !== event.pointerId) return;
    }
    const now = performance.now(); if (now - state.lastMove < 30) return; state.lastMove = now;
    const p = point(event); if (p) { state.lastPointer = p; send({ type: "pointer_move", ...p }); }
  };

  stage.onpointerdown = (event) => {
    if (event.pointerType === "touch") {
      event.preventDefault();
      const local = stageLocalPoint(event);
      activeTouches.set(event.pointerId, local);
      try { stage.setPointerCapture(event.pointerId); } catch {}
      if (activeTouches.size === 2) {
        touchTrack = null;
        if (state.pressedPointer) {
          send({ type: "pointer_up", ...(state.lastPointer || state.pressedPointer.point), button: state.pressedPointer.button });
          state.pressedPointer = null;
        }
        const pts = [...activeTouches.values()];
        pinchStart = {
          dist: Math.max(10, distanceBetween(pts[0], pts[1])),
          midX: (pts[0].sx + pts[1].sx) / 2,
          midY: (pts[0].sy + pts[1].sy) / 2,
          scale: state.zoom.scale,
          tx: state.zoom.tx,
          ty: state.zoom.ty,
        };
        return;
      }
      if (activeTouches.size === 1) {
        if (state.gestureMode === "drag") {
          const p = point(event); if (!p || state.pressedPointer) return;
          state.lastPointer = p;
          state.pressedPointer = { pointerId: event.pointerId, button: "left", point: p };
          send({ type: "pointer_down", ...p, button: "left" });
        } else {
          touchTrack = {
            pointerId: event.pointerId,
            startX: local.sx,
            startY: local.sy,
            lastX: local.sx,
            lastY: local.sy,
            startTime: performance.now(),
            moved: false,
          };
        }
      }
      return;
    }
    const p = point(event), mapped = button(event.button);
    if (!p || !mapped || state.pressedPointer) return;
    if (mapped !== "left") event.preventDefault();
    stage.setPointerCapture(event.pointerId); state.lastPointer = p;
    state.pressedPointer = { pointerId: event.pointerId, button: mapped, point: p };
    send({ type: "pointer_down", ...p, button: mapped });
  };

  const endTouchOrPointer = (event) => {
    if (event.pointerType === "touch") {
      activeTouches.delete(event.pointerId);
      if (activeTouches.size < 2) pinchStart = null;
      if (touchTrack && touchTrack.pointerId === event.pointerId) {
        const track = touchTrack;
        touchTrack = null;
        if (!track.moved && performance.now() - track.startTime < 350) {
          const p = point(event);
          if (p) {
            showTapRipple(event);
            send({ type: "click", ...p, button: "left", clickCount: 1 });
          }
        }
        return;
      }
    }
    releasePointer(event);
  };

  stage.onpointerup = endTouchOrPointer;
  stage.onpointercancel = endTouchOrPointer;
  stage.onlostpointercapture = endTouchOrPointer;
  stage.oncontextmenu = (event) => event.preventDefault();
  stage.onauxclick = (event) => event.preventDefault();
  stage.onwheel = (event) => {
    if (!state.connected) return;
    event.preventDefault();
    const p = point(event);
    if (p) state.lastPointer = p;
    send({ type: "wheel", ...(p || {}), deltaX: Math.max(-100000, Math.min(100000, event.deltaX)), deltaY: Math.max(-100000, Math.min(100000, event.deltaY)) });
  };

  // 普通字符（含粘贴）只从 input 取实际文本；组合键与特殊键按 Playwright 键名逐键发送。
  const keyName = (event) => {
    const names = { " ": "Space", Escape: "Escape", Esc: "Escape", Enter: "Enter", Tab: "Tab", Backspace: "Backspace", Delete: "Delete", Insert: "Insert", Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown", ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight", ArrowUp: "ArrowUp", ArrowDown: "ArrowDown", Control: "Control", Shift: "Shift", Alt: "Alt", Meta: "Meta" };
    if (names[event.key]) return names[event.key];
    if (/^F(?:[1-9]|1[0-2])$/.test(event.key)) return event.key;
    if (/^[a-zA-Z0-9]$/.test(event.key)) return event.key.toLowerCase();
    const codes = { Backquote: "Backquote", Minus: "Minus", Equal: "Equal", BracketLeft: "BracketLeft", BracketRight: "BracketRight", Backslash: "Backslash", Semicolon: "Semicolon", Quote: "Quote", Comma: "Comma", Period: "Period", Slash: "Slash" };
    return codes[event.code] || null;
  };
  let suppressInput = "";
  stage.oncompositionstart = () => { state.composing = true; };
  stage.oncompositionend = (event) => { state.composing = false; stage.value = ""; suppressInput = event.data || ""; insertText(event.data || ""); };
  stage.oninput = (event) => {
    if (state.composing) return;
    const value = stage.value || event.data || ""; stage.value = "";
    if (suppressInput && (value === suppressInput || event.data === suppressInput)) { suppressInput = ""; return; }
    suppressInput = "";
    insertText(value);
  };
  stage.onkeydown = (event) => {
    if (!state.connected || state.composing || event.isComposing || event.key === "Process" || event.key === "Dead") return;
    const modified = event.ctrlKey || event.metaKey || event.altKey;
    const special = modified || event.key.length !== 1;
    if (!special) return;
    // 粘贴由本地 textarea 的 input 事件取得真实文字，避免远端再执行一次快捷键。
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v") return;
    const key = keyName(event); if (!key) return;
    event.preventDefault();
    if (!state.heldKeys.has(key)) { state.heldKeys.add(key); send({ type: "key_down", key }); }
  };
  stage.onkeyup = (event) => { const key = keyName(event); if (key && state.heldKeys.delete(key)) { event.preventDefault(); send({ type: "key_up", key }); } };
  window.addEventListener("blur", releaseHeldInput);

  (async () => {
    updateControls();
    try {
      const headers = state.token ? { Authorization: "Bearer " + state.token } : {};
      let res = await fetch("/api/browser/status", { credentials: "same-origin", headers });
      if (res.status === 401) {
        state.token = "";
        sessionStorage.removeItem("pi-muse-browser-token");
        const silent = await fetch("/api/session", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accessKey: "" }),
        });
        if (silent.ok) {
          const data = await silent.json();
          state.token = data.token;
          sessionStorage.setItem("pi-muse-browser-token", data.token);
          res = await fetch("/api/browser/status", {
            credentials: "same-origin",
            headers: { Authorization: "Bearer " + state.token },
          });
        }
      }
      if (!res.ok) {
        setLoginVisible(true);
        setStatus("需要登录", "error");
        updateControls();
        return;
      }
      const statusData = await res.json();
      state.authed = true;
      if (statusData.viewport) state.viewport = statusData.viewport;
      state.handoff = statusData.handoff || null;
      setLoginVisible(false);
      updateControls();
      if (!statusData.enabled) {
        setStatus("服务端未启用浏览器", "error");
        return;
      }
      await refresh();
      await connect();
    } catch {
      setLoginVisible(true);
      updateControls();
    }
  })();
})();
</script>
</body>
</html>`;
