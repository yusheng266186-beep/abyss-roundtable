#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

# 默认走本机 CodeBuddy 微信登录授权（中国版）；如需切回 ~/.zshrc 里的备用 API Key，可设 WEREWOLF_CODEBUDDY_USE_API_KEY=1。
export CODEBUDDY_INTERNET_ENVIRONMENT="${CODEBUDDY_INTERNET_ENVIRONMENT:-internal}"
if [[ "${WEREWOLF_CODEBUDDY_USE_API_KEY:-0}" == "1" && -z "${CODEBUDDY_API_KEY:-}" && -f "${HOME:-}/.zshrc" ]] && command -v zsh >/dev/null 2>&1; then
  _cb_key="$(zsh -ic 'printf "%s" "${CODEBUDDY_API_KEY:-}"' 2>/dev/null || true)"
  if [[ -n "$_cb_key" ]]; then export CODEBUDDY_API_KEY="$_cb_key"; fi
  unset _cb_key
fi

NODE="${NODE:-$(command -v node || true)}"
supported_node() {
  [[ -n "$1" ]] && "$1" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)'
}
if ! supported_node "$NODE"; then NODE="$HOME/.local/bin/node"; fi
if ! supported_node "$NODE"; then
  echo '请先安装 Node.js 22 或更新版本。' >&2
  exit 1
fi

export HOST="${HOST:-127.0.0.1}" PORT="${PORT:-3900}"
URL="http://127.0.0.1:$PORT/"
echo "正在启动《深渊圆桌 · 盐湖之下》 $URL"
"$NODE" --input-type=module <<'JS'
import { createServer } from 'node:net'
const { HOST, PORT } = process.env
const port = Number(PORT)
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('PORT 必须为 1 至 65535 的整数。')
  process.exit(1)
}
const test = createServer()
test.once('error', error => {
  console.error(error.code === 'EADDRINUSE' ? '端口 ' + port + ' 已被占用，请关闭原服务或设置其他 PORT。' :
    '无法监听 ' + HOST + ':' + port + '（' + error.code + '）')
  process.exitCode = 1
})
test.listen(port, HOST, () => test.close())
JS

random_token() { "$NODE" -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))'; }
ADMIN_TOKEN="$(random_token)"
ADMIN_BOOTSTRAP_TOKEN="$(random_token)"
ready_file="$(mktemp "${TMPDIR:-/tmp}/arena-ready.XXXXXXXX")"
server_pid=''
probe_pid=''
cleanup() {
  trap - EXIT
  trap '' HUP INT TERM
  rm -f "$ready_file"
  if [[ -n "$probe_pid" ]]; then
    kill -TERM "$probe_pid" 2>/dev/null || true
    wait "$probe_pid" 2>/dev/null || true
  fi
  if [[ -n "$server_pid" ]]; then
    echo '正在关闭裁判、模型进程与语音服务…'
    kill -TERM "$server_pid" 2>/dev/null || true
    "$NODE" -e 'setTimeout(() => { try { process.kill(+process.argv[1], "SIGKILL") } catch {} }, 18000)' "$server_pid" &
    local watchdog=$!
    wait "$server_pid" 2>/dev/null || true
    kill -KILL "$watchdog" 2>/dev/null || true
    wait "$watchdog" 2>/dev/null || true
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

# 关闭终端时由本脚本统一通知裁判，留出归档与回收子进程的时间。
(trap '' HUP; export ADMIN_TOKEN ADMIN_BOOTSTRAP_TOKEN ARENA_NOTIFY_FD=3; exec "$NODE" server/index.js 3>"$ready_file") &
server_pid=$!
echo '等待本机裁判就绪，语音模型按需加载…'
ADMIN_TOKEN="$ADMIN_TOKEN" "$NODE" --input-type=module - "$server_pid" "$ready_file" <<'JS' &
import { statSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
const { PORT, ADMIN_TOKEN } = process.env
const deadline = Date.now() + Number(process.env.WEREWOLF_TTS_START_TIMEOUT_MS || 30000) + 15000
let result
while (Date.now() < deadline) {
  try { process.kill(Number(process.argv[2]), 0) } catch { break }
  if (!statSync(process.argv[3]).size) { await delay(100); continue }
  try {
    const response = await fetch('http://127.0.0.1:' + PORT + '/api/health', {
      headers: { 'X-Admin-Token': ADMIN_TOKEN }, redirect: 'error', signal: AbortSignal.timeout(Math.max(1, deadline - Date.now()))
    })
    if (response.status === 403) break
    if (response.ok) {
      result = await response.json()
      break
    }
  } catch { /* 尚未监听 */ }
  await delay(250)
}
if (!result) {
  console.error('本次裁判未就绪，请检查启动日志、端口和监听地址。')
  process.exit(1)
}
const names = { codex: 'OpenAI Codex', agy: 'Antigravity · agy', codebuddy: 'CodeBuddy', doubao: '豆包 CLI' }
for (const [key, name] of Object.entries(names)) {
  const { executable, authMarker, pool } = result.cli[key]
  const ready = executable && (pool ? pool.script && pool.available > 0 : authMarker)
  const detail = pool ? ' · 独立槽位 ' + (pool.available ?? '—') + '/' + (pool.slots ?? '—') +
    (pool.busy ? ' · 锁占用' : ' · 锁空闲') : ''
  console.log(name + '　' + (!executable ? '未安装' : ready ? '本机检查就绪' : '请检查登录或配置') + detail)
}
const { ok, ready, device, queueLength, model, standby } = result.tts
console.log(model + '　' + (standby ? '按需加载' : ok && ready ? '预热完成 · ' + device + ' · 队列 ' + queueLength : '已降级为字幕'))
for (const url of result.lanOrigins) console.log('局域网候选地址　' + url + '　请在联机演播台复制授权链接')
JS
probe_pid=$!
wait "$probe_pid"
probe_pid=''
unset ADMIN_TOKEN
echo "正在打开一次性导演入口，按 Ctrl+C 停止服务。"
open "${URL}?boot=$ADMIN_BOOTSTRAP_TOKEN" || echo "请打开裁判打印的一次性导演入口"
unset ADMIN_BOOTSTRAP_TOKEN
wait "$server_pid"
server_pid=''
