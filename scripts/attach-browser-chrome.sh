#!/bin/sh
set -eu

# 以普通命令行方式拉起带远程调试端口的真实 Chrome，供 pi-muse 服务端附着（附着模式是唯一模式）。
# Chrome 本体不经 Playwright、不带任何自动化注入标志；调试端口只绑定本机回环。
# 服务端配置 tools.browser.cdpUrl 指向这里输出的端点即可。
#
# 用法：scripts/attach-browser-chrome.sh [profile目录]
# 可用环境变量：
#   PI_MUSE_CDP_PORT             调试端口，默认 9222
#   PI_MUSE_BROWSER_PROFILE      profile 目录，默认 ./.pi-muse/runtime/browser/profile
#   PI_MUSE_CHROME               Chrome 可执行文件路径（默认按平台探测）
#   PI_MUSE_BROWSER_WINDOW_SIZE  窗口尺寸，默认 1440x900

port="${PI_MUSE_CDP_PORT:-9222}"
profile="${1:-${PI_MUSE_BROWSER_PROFILE:-./.pi-muse/runtime/browser/profile}}"
window="${PI_MUSE_BROWSER_WINDOW_SIZE:-1440x900}"

case "$(uname -s)" in
  Darwin) chrome="${PI_MUSE_CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}" ;;
  *) chrome="${PI_MUSE_CHROME:-google-chrome-stable}" ;;
esac

if [ ! -x "$chrome" ] && ! command -v "$chrome" >/dev/null 2>&1; then
  echo "Chrome not found: $chrome (set PI_MUSE_CHROME)" >&2
  exit 2
fi

# 已有调试端点在运行时直接复用，幂等。
if curl -fsS "http://127.0.0.1:${port}/json/version" >/dev/null 2>&1; then
  echo "Chrome debug endpoint already running at http://127.0.0.1:${port}"
  exit 0
fi

case "$(uname -s)" in
  Linux)
    if [ -z "${DISPLAY:-}" ]; then
      echo "No DISPLAY available: start Xvfb first (the browser container entrypoint handles this itself)." >&2
      exit 2
    fi
    ;;
esac

mkdir -p "$profile"
# 上次崩溃/强杀残留的 singleton 锁只代表旧进程，不代表浏览数据；清掉避免 Chrome 拒绝启动。
rm -f "$profile/SingletonCookie" "$profile/SingletonLock" "$profile/SingletonSocket"

# 普通命令行启动：没有 --enable-automation、没有 Playwright 注入；
# --disable-blink-features=AutomationControlled 只是保险（普通 Chrome 本就关闭 navigator.webdriver）。
"$chrome" \
  --remote-debugging-port="$port" \
  --user-data-dir="$profile" \
  --window-position=0,0 \
  --window-size="$window" \
  --no-first-run \
  --no-default-browser-check \
  --disable-blink-features=AutomationControlled \
  --hide-crash-restore-bubble \
  --test-type >/dev/null 2>&1 &

i=0
while [ "$i" -lt 150 ]; do
  if curl -fsS "http://127.0.0.1:${port}/json/version" >/dev/null 2>&1; then
    echo "Chrome ready: tools.browser.cdpUrl = http://127.0.0.1:${port} (profile: $profile)"
    exit 0
  fi
  sleep 0.1
  i=$((i + 1))
done
echo "Chrome did not expose http://127.0.0.1:${port}/json/version in time" >&2
exit 2
