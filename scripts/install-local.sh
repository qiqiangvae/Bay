#!/usr/bin/env bash
# 本地打包安装：把当前工作区打成 universal 包，替换 /Applications/Bay.app 并启动。
# 只在开发机自己验证功能时用，不走发版（不升版本、不打 tag、不碰 brew、不推远端）。
# 用法：bash scripts/install-local.sh（任意目录执行都行，脚本自己回到仓库根）
#
# 前置：钥匙串里有 "Bay Self-Signed"（安全身份固定，换证书会让 TCC 里已授权的文件夹全部失效）。
# 打包失败时不会动 /Applications/Bay.app；换包失败会自动还原旧版本。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

NAME=Bay
APP="/Applications/$NAME.app"
NEW_APP="/Applications/.$NAME.app.new"
OLD_APP="/Applications/.$NAME.app.old"
BUNDLE="target/universal-apple-darwin/release/bundle/macos/$NAME.app"

if ! security find-identity -v -p codesigning | grep -q "Bay Self-Signed"; then
  echo "钥匙串里没有 Bay Self-Signed 签名证书，见 docs/agents/release.md 末尾" >&2
  exit 1
fi

echo "== 打包源码：$(git describe --tags --always --dirty)"
pnpm tauri build --target universal-apple-darwin

echo "== 校验产物"
codesign --verify --deep --strict "$BUNDLE"
lipo -info "$BUNDLE/Contents/MacOS/$NAME"

echo "== 关闭正在运行的 $NAME"
osascript -e "quit app \"$NAME\"" 2>/dev/null || true
for _ in $(seq 1 40); do pgrep -x "$NAME" >/dev/null || break; sleep 0.5; done
if pgrep -x "$NAME" >/dev/null; then
  echo "$NAME 没退出（可能有未保存状态），手动退出后再跑一次" >&2
  exit 1
fi

echo "== 替换 $APP"
rm -rf "$NEW_APP" "$OLD_APP"
ditto --rsrc --extattr --noqtn "$BUNDLE" "$NEW_APP"
codesign --verify --deep --strict "$NEW_APP"
if [[ -d "$APP" ]]; then mv "$APP" "$OLD_APP"; fi
if ! mv "$NEW_APP" "$APP"; then
  if [[ -d "$OLD_APP" ]]; then mv "$OLD_APP" "$APP"; fi
  echo "替换失败，已还原旧版本" >&2
  exit 1
fi
rm -rf "$OLD_APP"

echo "== 启动"
open "$APP"
sleep 3
if pgrep -fl "$APP/Contents/MacOS/$NAME" >/dev/null; then
  echo "已装好并启动：$APP  版本 $(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Contents/Info.plist")"
else
  echo "启动后进程不在，查 ~/Library/Logs/DiagnosticReports 是否有崩溃报告" >&2
  exit 1
fi
