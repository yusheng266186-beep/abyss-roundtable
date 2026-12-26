#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

NODE=/Users/yusheng/.local/bin/node
if [[ ! -x "$NODE" ]]; then NODE="$(command -v node || true)"; fi
if [[ -z "$NODE" ]] || ! "$NODE" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)'; then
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

ADMIN_TOKEN="$("$NODE" -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))')"
server_pid=''
probe_pid=''
cleanup() {
  trap - EXIT
  trap '' HUP INT TERM
  if [[ -n "$probe_pid" ]]; then
    kill -TERM "$probe_pid" 2>/dev/null || true
    wait "$probe_pid" 2>/dev/null || true
  fi
  if [[ -n "$server_pid" ]]; then
    echo '正在关闭裁判、模型进程与语音服务…'
    kill -TERM "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

# 关闭终端时由本脚本统一通知裁判，留出归档与回收子进程的时间。
(trap '' HUP; export ADMIN_TOKEN; exec "$NODE" server/index.js) &
server_pid=$!
echo '等待本机裁判与 Ming-3.0 预热，首次加载可能稍久…'
ADMIN_TOKEN="$ADMIN_TOKEN" "$NODE" --input-type=module - "$server_pid" <<'JS' &
import { setTimeout as delay } from 'node:timers/promises'
const { PORT, ADMIN_TOKEN } = process.env
const deadline = Date.now() + Number(process.env.WEREWOLF_TTS_START_TIMEOUT_MS || 30000) + 15000
let result
while (Date.now() < deadline) {
  try { process.kill(Number(process.argv[2]), 0) } catch { break }
  try {
    const response = await fetch('http://127.0.0.1:' + PORT + '/api/health', {
      headers: { 'X-Admin-Token': ADMIN_TOKEN }, signal: AbortSignal.timeout(Math.max(1, deadline - Date.now()))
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
const { ok, ready, device, queueLength } = result.tts
console.log('Ming-3.0　' + (ok && ready ? '预热完成 · ' + device + ' · 队列 ' + queueLength : '已降级为字幕'))
for (const url of result.lanOrigins) console.log('局域网候选地址　' + url + '　请在联机演播台复制授权链接')
JS
probe_pid=$!
wait "$probe_pid"
probe_pid=''
unset ADMIN_TOKEN
echo "本机导演台 $URL　按 Ctrl+C 停止服务。"
open "$URL" || echo "请在浏览器中打开 $URL"
wait "$server_pid"
server_pid=''
