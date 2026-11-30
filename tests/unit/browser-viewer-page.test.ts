import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { createBrowserViewerPage } from "../../src/modules/browser/http/browser-viewer-page.js";

const extractScript = () => {
  const page = createBrowserViewerPage();
  const match = page.match(/<script>([\s\S]*)<\/script>/);
  assert.ok(match?.[1], "viewer page must contain inline script");
  return match[1];
};

type FetchCall = { path: string; init?: RequestInit };

class MockElement {
  id = "";
  tagName = "DIV";
  value = "";
  textContent = "";
  hidden = false;
  disabled = false;
  className = "";
  tabIndex = 0;
  role = "";
  title = "";
  type = "";
  multiple = false;
  accept = "";
  href = "";
  download = "";
  files: unknown[] = [];
  clientWidth = 390;
  clientHeight = 720;
  width = 1280;
  height = 800;
  children: MockElement[] = [];
  style: Record<string, string> = {};
  onclick?: (event?: Record<string, unknown>) => unknown;
  onkeydown?: (event: Record<string, unknown>) => unknown;
  onkeyup?: (event: Record<string, unknown>) => unknown;
  onchange?: (event?: Record<string, unknown>) => unknown;
  onsubmit?: (event: Record<string, unknown>) => unknown;
  onpointerdown?: (event: Record<string, unknown>) => unknown;
  onpointermove?: (event: Record<string, unknown>) => unknown;
  onpointerup?: (event: Record<string, unknown>) => unknown;
  onpointercancel?: (event: Record<string, unknown>) => unknown;
  onlostpointercapture?: (event: Record<string, unknown>) => unknown;
  oncontextmenu?: (event: Record<string, unknown>) => unknown;
  onauxclick?: (event: Record<string, unknown>) => unknown;
  onwheel?: (event: Record<string, unknown>) => unknown;
  oncompositionstart?: () => void;
  oncompositionend?: (event: Record<string, unknown>) => void;
  oninput?: (event: Record<string, unknown>) => void;

  classList = {
    _set: new Set<string>(),
    add(name: string) { this._set.add(name); },
    remove(name: string) { this._set.delete(name); },
    toggle(name: string, force?: boolean) {
      const next = force === undefined ? !this._set.has(name) : force;
      if (next) this._set.add(name); else this._set.delete(name);
      return next;
    },
    contains(name: string) { return this._set.has(name); },
  };
  setAttribute(name: string, value: string) {
    (this as unknown as Record<string, string>)[name] = value;
  }
  getAttribute(name: string) {
    return (this as unknown as Record<string, string>)[name] ?? null;
  }
  addEventListener?(_type: string, _fn: () => void): void;

  constructor(tag = "div") {
    this.tagName = tag.toUpperCase();
  }
  appendChild(child: MockElement) {
    this.children.push(child);
    return child;
  }
  append(...items: MockElement[]) {
    this.children.push(...items);
  }
  replaceChildren(...items: MockElement[]) {
    this.children = [...items];
  }
  remove() {}
  focus() {}
  click() {
    this.onclick?.({ stopPropagation() {}, preventDefault() {} });
  }
  setPointerCapture() {}
  dispatchEvent(event: Record<string, unknown>) {
    if (event.type === "keydown" || event.key !== undefined) return this.onkeydown?.(event);
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight };
  }
  getContext() {
    return {
      clearRect() {},
      drawImage() {},
    };
  }
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 15));

const encodeBinaryFrame = (meta: object) => {
  const metaBytes = new TextEncoder().encode(JSON.stringify(meta));
  const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const out = new Uint8Array(4 + metaBytes.length + jpegBytes.length);
  new DataView(out.buffer).setUint32(0, metaBytes.length);
  out.set(metaBytes, 4);
  out.set(jpegBytes, 4 + metaBytes.length);
  return out.buffer;
};

const readyMessage = (viewport: Record<string, unknown>, tabs?: Array<Record<string, unknown>>) =>
  JSON.stringify({
    type: "ready",
    tabs: tabs ?? [{ id: "tab-1", title: "Home", url: "https://example.test/", active: true, loading: false }],
    activeTabId: "tab-1",
    viewport,
    files: { uploads: [], downloads: [] },
    handoff: null,
    frameFormat: "binary",
  });

const setupViewerHarness = (options: {
  href?: string;
  innerWidth?: number;
  innerHeight?: number;
  stageWidth?: number;
  stageHeight?: number;
  canvasWidth?: number;
  canvasHeight?: number;
  fetchHandler?: (path: string, init?: RequestInit) => { status?: number; body?: unknown };
} = {}) => {
  const elements = new Map<string, MockElement>();
  const ensureEl = (id: string) => {
    let el = elements.get(id);
    if (!el) {
      el = new MockElement();
      el.id = id;
      el.hidden = ["toolDrawer", "drawerBackdrop", "nativeInputBar", "handoffBanner", "handoffDone"].includes(id);
      if (id === "stage") {
        el.clientWidth = options.stageWidth ?? 390;
        el.clientHeight = options.stageHeight ?? 720;
      }
      if (id === "canvas") {
        el.clientWidth = options.canvasWidth ?? options.stageWidth ?? 390;
        el.clientHeight = options.canvasHeight ?? options.stageHeight ?? 720;
      }
      elements.set(id, el);
    }
    return el;
  };
  for (const id of [
    "status", "loginModal", "loginError", "viewportWrap", "zoomReset",
    "filesBadge", "uploadPrompt",
    "handoffBanner", "handoffReason", "handoffDone", "back", "forward", "reload", "go",
    "newTab", "address", "keyboard", "inputToggle", "filesToggle",
    "gestureToggle", "textInput", "textSend",
    "keyEnter", "keyBackspace", "keyTab", "keyEsc", "reconnect",
    "toolHandle", "toolDrawer", "drawerBackdrop", "drawerClose", "inputClose",
    "tabsList", "empty", "canvas",
    "filesPanel", "filesRefresh", "filesClose", "filesStatus", "uploads", "downloads",
    "uploadPromptOpen", "stage", "tapRipple", "nativeInputBar", "login", "accessKey", "loginSubmit",
    "secureMark", "pageFrame", "connDot", "emptyText", "emptySpinner", "frameMeta", "gestureLabel",
  ]) {
    ensureEl(id);
  }

  const replacedUrls: string[] = [];
  const fetchCalls: FetchCall[] = [];
  const sockets: MockWebSocket[] = [];
  const storage = new Map<string, string>();
  const url = new URL(options.href ?? "http://127.0.0.1:12330/browser");
  const location = {
    get href() { return url.toString(); },
    protocol: url.protocol,
    host: url.host,
    pathname: url.pathname,
    search: url.search,
    hash: url.hash,
  };

  class MockWebSocket {
    static OPEN = 1;
    readyState = 1;
    binaryType = "";
    sent: string[] = [];
    onopen?: () => void;
    onclose?: () => void;
    onerror?: () => void;
    onmessage?: (event: { data: unknown }) => void;
    constructor(public readonly url: string) {
      sockets.push(this);
      queueMicrotask(() => this.onopen?.());
    }
    send(payload: string) {
      this.sent.push(payload);
    }
    close() {
      this.readyState = 3;
    }
  }

  class MockImage {
    width = 1280;
    height = 800;
    onload?: () => void;
    onerror?: () => void;
    set src(_value: string) {
      queueMicrotask(() => this.onload?.());
    }
  }

  const NativeURL = URL;
  class WrappedURL extends NativeURL {
    static override createObjectURL() { return "blob:mock"; }
    static override revokeObjectURL() {}
  }

  const mockFetch = async (path: string, init?: RequestInit) => {
    fetchCalls.push({ path, init });
    const handled = options.fetchHandler?.(path, init);
    if (handled) {
      const status = handled.status ?? 200;
      return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => handled.body ?? {},
      };
    }
    if (path === "/api/browser/status") {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          enabled: true,
          running: false,
          viewerPath: "/browser",
          tabsCount: 1,
          activeTabId: "tab-1",
          viewport: { preset: "desktop", width: 1280, height: 800, mobile: false },
          pendingUploadsCount: 0,
          downloadsCount: 0,
          handoff: null,
        }),
      };
    }
    if (path === "/api/browser/tabs") {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          tabs: [{ id: "tab-1", title: "Home", url: "https://example.test/", active: true, loading: false }],
        }),
      };
    }
    if (path === "/api/browser/ws-ticket") {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ticket: "ws-ticket-1", expiresAt: new Date(Date.now() + 60_000).toISOString() }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };

  const windowListeners = new Map<string, Array<(event?: { key?: string }) => void>>();
  const doc = {
    // 不按需创建：只有页面 HTML 真正包含的元素才存在，与真实 DOM 语义一致。
    getElementById: (id: string) => elements.get(id),
    createElement: (tag: string) => new MockElement(tag),
    activeElement: null,
    visibilityState: "visible",
    addEventListener: (event: string, fn: () => void) => windowListeners.set(event, [fn]),
    body: new MockElement("body"),
  };

  runInNewContext(extractScript(), {
    document: doc,
    window: {
      innerWidth: options.innerWidth ?? 1280,
      innerHeight: options.innerHeight ?? 800,
      addEventListener: (event: string, fn: () => void) => {
        const list = windowListeners.get(event) ?? [];
        list.push(fn);
        windowListeners.set(event, list);
      },
      confirm: () => true,
    },
    location,
    history: {
      state: null,
      replaceState(_state: unknown, _title: string, nextUrl: string) {
        replacedUrls.push(nextUrl);
      },
    },
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, val: string) => storage.set(key, val),
      removeItem: (key: string) => storage.delete(key),
    },
    fetch: mockFetch,
    WebSocket: MockWebSocket,
    Image: MockImage,
    Blob: class { constructor(public parts: unknown[], public opts?: unknown) {} },
    URL: WrappedURL,
    KeyboardEvent: class { constructor(public type: string, public init: Record<string, unknown>) { Object.assign(this, init); } },
    TextDecoder,
    performance: { now: () => 1000 },
    AbortController,
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms).unref(),
    clearTimeout,
    atob,
    btoa,
  });

  return { elements, replacedUrls, fetchCalls, sockets, windowListeners, doc };
};

test("browser viewer strips URL key params, supports silent cookie boot and fallback login modal", async () => {
  const { elements, replacedUrls, sockets } = setupViewerHarness({
    href: "http://127.0.0.1:12330/browser?accessKey=secret&foo=bar#hash",
  });
  await flush();
  assert.deepEqual(replacedUrls, ["/browser?foo=bar#hash"]);
  assert.equal(elements.get("loginModal")!.hidden, true);
  assert.equal(sockets.length, 1);

  // 未登录且空 accessKey 被拒时弹登录框，通过 POST /api/session 认证后自动建流。
  let authed = false;
  const authHarness = setupViewerHarness({
    fetchHandler: (path, init) => {
      if (path === "/api/browser/status") {
        if (!authed) return { status: 401, body: { error: "Unauthorized" } };
        return {
          status: 200,
          body: {
            enabled: true,
            running: true,
            viewerPath: "/browser",
            tabsCount: 1,
            activeTabId: "tab-1",
            viewport: { preset: "desktop", width: 1280, height: 800, mobile: false },
            pendingUploadsCount: 0,
            downloadsCount: 0,
            handoff: null,
          },
        };
      }
      if (path === "/api/session") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { accessKey?: string };
        if (body.accessKey === "correct-key") {
          authed = true;
          return { status: 200, body: { token: "tok-123" } };
        }
        return { status: 401, body: { error: "Invalid key" } };
      }
      return undefined as never;
    },
  });
  await flush();
  assert.equal(authHarness.elements.get("loginModal")!.hidden, false);
  authHarness.elements.get("accessKey")!.value = "correct-key";
  await authHarness.elements.get("login")!.onsubmit?.({ preventDefault() {} });
  await flush();
  assert.equal(authHarness.elements.get("loginModal")!.hidden, true);
  assert.equal(authHarness.elements.get("accessKey")!.value, "");
  assert.equal(authHarness.sockets.length, 1);
});

test("browser viewer acks every binary frame on arrival (sessionId, no piSessionId), inactive tabs included", async () => {
  const { sockets } = setupViewerHarness();
  await flush();
  const ws = sockets[0]!;
  ws.onmessage?.({ data: readyMessage({ preset: "desktop", width: 1280, height: 800, mobile: false }) });

  ws.onmessage?.({
    data: encodeBinaryFrame({
      tabId: "tab-1",
      frameId: 1,
      sessionId: "cast-sess-1",
      width: 1280,
      height: 800,
      timestamp: 1,
    }),
  });
  // 非活动标签页的迟到帧也要按其 sessionId 干净回执。
  ws.onmessage?.({
    data: encodeBinaryFrame({
      tabId: "tab-other",
      frameId: 2,
      sessionId: "cast-sess-2",
      width: 1280,
      height: 800,
      timestamp: 2,
    }),
  });
  await flush();

  // 收到即回执：ack 按帧到达顺序同步发出（解码前），携带 sessionId 且不带 piSessionId。
  const acks = ws.sent
    .map((raw) => JSON.parse(raw) as Record<string, unknown>)
    .filter((msg) => msg.type === "frame_ack");
  assert.deepEqual(acks, [
    { type: "frame_ack", frameId: 1, sessionId: "cast-sess-1" },
    { type: "frame_ack", frameId: 2, sessionId: "cast-sess-2" },
  ]);
  for (const ack of acks) {
    assert.equal("piSessionId" in ack, false);
  }
});

test("viewer maps touch gestures & IME input, never rewrites the shared viewport, and updates realtime banners", async () => {
  const { elements, fetchCalls, sockets, doc } = setupViewerHarness({
    innerWidth: 390,
    innerHeight: 844,
    stageWidth: 390,
    stageHeight: 700,
    canvasWidth: 390,
    canvasHeight: 700,
  });
  await flush();
  const ws = sockets[0]!;
  ws.onmessage?.({ data: readyMessage({ preset: "desktop", width: 1280, height: 800, mobile: false }) });

  // 视口是服务端全局状态（默认桌面 1280×800）：本页面只读展示，就绪时零 viewport 消息。
  assert.equal(ws.sent.map((s) => JSON.parse(s)).find((m) => m.type === "viewport"), undefined);

  // 模拟服务端把视口切到手机预设 + 帧元数据，验证坐标映射按当前视口换算。
  ws.onmessage?.({
    data: JSON.stringify({
      type: "viewport",
      viewport: { preset: "mobile", width: 390, height: 700, mobile: true },
    }),
  });
  ws.onmessage?.({
    data: encodeBinaryFrame({
      tabId: "tab-1",
      frameId: 10,
      sessionId: "cast-mob",
      width: 390,
      height: 700,
      timestamp: 10,
    }),
  });
  await flush();
  ws.sent.length = 0;

  // 状态胶囊使用人类可读文案 + 色点，帧号单独放在次要文案里。
  assert.match(elements.get("status")!.textContent, /^已连接 · 手机 390×700$/);
  assert.match(elements.get("connDot")!.className, /live/);
  assert.match(elements.get("frameMeta")!.textContent, /^帧 \d+$/);
  assert.equal(elements.get("empty")!.hidden, true);
  // 地址栏安全标记跟随协议：https 显示锁，否则显示地球。
  assert.equal(elements.get("secureMark")!.textContent, "🔒");
  elements.get("address")!.value = "http://example.test/";
  elements.get("address")!.oninput?.({} as never);
  assert.equal(elements.get("secureMark")!.textContent, "🌐");

  const keyboard = elements.get("keyboard")!;
  // 1. Short touch tap -> click at mapped coordinate
  keyboard.onpointerdown?.({ pointerType: "touch", pointerId: 1, clientX: 120, clientY: 200, preventDefault() {} });
  keyboard.onpointerup?.({ pointerType: "touch", pointerId: 1, clientX: 121, clientY: 201 });
  // 2. Touch drag in scroll mode -> wheel scroll
  keyboard.onpointerdown?.({ pointerType: "touch", pointerId: 2, clientX: 150, clientY: 300, preventDefault() {} });
  keyboard.onpointermove?.({ pointerType: "touch", pointerId: 2, clientX: 150, clientY: 240 });
  keyboard.onpointerup?.({ pointerType: "touch", pointerId: 2, clientX: 150, clientY: 240 });
  // 3. Switch gesture mode to drag -> emits pointer_down / pointer_move / pointer_up
  elements.get("gestureToggle")!.click();
  keyboard.onpointerdown?.({ pointerType: "touch", pointerId: 3, clientX: 50, clientY: 50, preventDefault() {} });
  keyboard.onpointermove?.({ pointerType: "touch", pointerId: 3, clientX: 80, clientY: 60 });
  keyboard.onpointerup?.({ pointerType: "touch", pointerId: 3, clientX: 80, clientY: 60 });
  // 3.5 输入条从抽屉弹出时抽屉自动收起，输入区不被遮挡。
  elements.get("nativeInputBar")!.hidden = true; // 还原真实页面 hidden 属性初始态
  elements.get("toolHandle")!.click();
  assert.ok(!elements.get("toolDrawer")!.hidden, "drawer opens from handle");
  elements.get("inputToggle")!.click();
  assert.equal(elements.get("nativeInputBar")!.hidden, false, "input bar becomes visible");
  assert.ok(elements.get("toolDrawer")!.hidden, "drawer auto-collapses when input bar pops out");

  // 4. Native input bar sends Chinese text cleanly
  elements.get("textInput")!.value = "你好世界";
  elements.get("textSend")!.click();

  const sent = ws.sent.map((s) => JSON.parse(s) as Record<string, unknown>);
  assert.ok(sent.some((m) => m.type === "click" && Math.round(Number(m.x)) === 121));
  assert.ok(sent.some((m) => m.type === "wheel" && Number(m.deltaY) > 0));
  assert.ok(sent.some((m) => m.type === "pointer_down") && sent.some((m) => m.type === "pointer_up"));
  assert.ok(sent.some((m) => m.type === "insert_text" && m.text === "你好世界"));
  assert.equal(elements.get("textInput")!.value, "");
  // 全程（手势 + 输入）不得有任何改写共享视口的消息。
  assert.equal(sent.find((m) => m.type === "viewport"), undefined);

  // 5. Real-time WS files & handoff notifications without polling
  ws.onmessage?.({
    data: JSON.stringify({
      type: "files",
      uploads: [{ id: "up-1", tabId: "tab-1", multiple: false, accept: ".png", createdAt: new Date().toISOString() }],
      downloads: [],
    }),
  });
  assert.equal(elements.get("uploadPrompt")!.hidden, false);
  assert.equal(elements.get("filesBadge")!.textContent, "1");

  ws.onmessage?.({
    data: JSON.stringify({
      type: "handoff",
      handoff: { id: "h-1", tabId: "tab-1", reason: "请扫码登录", url: "https://example.test/login", createdAt: new Date().toISOString() },
    }),
  });
  assert.equal(elements.get("handoffBanner")!.hidden, false);
  assert.match(elements.get("handoffReason")!.textContent, /请扫码登录/);

  await elements.get("handoffDone")!.click();
  await flush();
  assert.ok(fetchCalls.some((c) => c.path === "/api/browser/handoff" && c.init?.method === "DELETE"));
  assert.equal(elements.get("handoffBanner")!.hidden, true);
  assert.equal(elements.get("handoffDone")!.hidden, true);
  assert.equal(elements.get("status")!.textContent, "已交回 Agent");
});

test("viewer keeps input and handoff controls outside the secondary menu", async () => {
  const page = createBrowserViewerPage();
  assert.match(page, /<footer[^>]*>[\s\S]*?id="inputToggle"[\s\S]*?id="toolHandle"[\s\S]*?id="handoffDone"[\s\S]*?<\/footer>/);
  assert.doesNotMatch(page, /drawerPin|drawer-pinned/);
  const { elements, sockets, windowListeners } = setupViewerHarness({ innerWidth: 390, innerHeight: 780 });
  await flush();
  const ws = sockets[0]!;
  ws.onmessage?.({ data: readyMessage({ preset: "desktop", width: 1280, height: 800, mobile: false }, [
    { id: "tab-1", title: "Home", url: "https://example.test/", active: true, loading: false },
    { id: "tab-2", title: "Docs", url: "https://docs.example.test/", active: false, loading: false },
  ]) });
  assert.equal(elements.get("toolDrawer")!.hidden, true);
  elements.get("inputToggle")!.click();
  assert.equal(elements.get("nativeInputBar")!.hidden, false);
  elements.get("inputClose")!.click();
  assert.equal(elements.get("nativeInputBar")!.hidden, true);
  elements.get("toolHandle")!.click();
  assert.equal(elements.get("toolDrawer")!.hidden, false);
  assert.equal(elements.get("tabsList")!.children.length, 2);
  windowListeners.get("keydown")?.forEach((fn) => fn({ key: "Escape" }));
  assert.equal(elements.get("toolDrawer")!.hidden, true);
  assert.equal(elements.get("drawerBackdrop")!.hidden, true);
  ws.onmessage?.({ data: JSON.stringify({ type: "handoff", handoff: { id: "h-1", tabId: "tab-2", reason: "请登录" } }) });
  assert.equal(elements.get("handoffDone")!.hidden, false);
  assert.equal(elements.get("handoffDone")!.disabled, true, "cannot complete on the wrong tab");
  assert.equal(ws.sent.some((raw) => JSON.parse(raw).type === "viewport"), false);
});


test("returning from lock replaces even an apparently open socket", async () => {
  const { sockets, doc, windowListeners, elements, fetchCalls } = setupViewerHarness({});
  await flush();
  const ready = readyMessage({ preset: "desktop", width: 1280, height: 800, mobile: false });
  const old = sockets[0]!;
  old.onmessage?.({ data: ready });
  doc.visibilityState = "hidden";
  windowListeners.get("visibilitychange")?.forEach((fn) => fn());
  assert.equal(sockets.length, 1);
  doc.visibilityState = "visible";
  windowListeners.get("visibilitychange")?.forEach((fn) => fn());
  await flush();
  assert.equal(sockets.length, 2);
  assert.equal(fetchCalls.filter((call) => call.path === "/api/browser/ws-ticket").length, 2);
  sockets[1]!.onmessage?.({ data: ready });
  old.onmessage?.({ data: JSON.stringify({ type: "error", error: "stale" }) });
  assert.equal(elements.get("status")!.textContent, "已连接");
});
