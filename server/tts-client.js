import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./tts_daemon.py', import.meta.url))
const python = '/Volumes/TiPlus7100/Documents/antigravity-scratch/tts-voice-test/.venv/bin/python'
const local = 'http://127.0.0.1:3911'
let child, starting

function terminate() {
  child?.kill('SIGTERM')
}

async function shutdown(signal) {
  await stop()
  if (!process.listenerCount(signal)) process.kill(process.pid, signal)
}

function start() {
  if (starting) return starting
  const proc = spawn(process.env.WEREWOLF_TTS_PYTHON || process.env.TTS_PYTHON || python,
    ['-u', script], { stdio: ['ignore', 'pipe', 'pipe'] })
  child = proc
  process.once('exit', terminate)
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
  starting = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('语音预热超时'))
      proc.kill('SIGKILL')
    }, Number(process.env.WEREWOLF_TTS_START_TIMEOUT_MS || 30000))
    let diagnostic = ''
    proc.stderr.setEncoding('utf8').on('data', chunk => { diagnostic = (diagnostic + chunk).slice(-500) })
    const lines = createInterface({ input: proc.stdout })
    lines.on('line', line => {
      if (!line.startsWith('{')) return
      let status
      try { status = JSON.parse(line) } catch { return }
      if (status.ready) {
        clearTimeout(timer)
        resolve()
      }
    })
    proc.once('error', reject)
    proc.once('close', () => {
      clearTimeout(timer)
      process.off('exit', terminate)
      process.off('SIGINT', shutdown)
      process.off('SIGTERM', shutdown)
      child = starting = undefined
      reject(new Error(diagnostic.trim().split('\n').at(-1) || '语音服务已退出'))
    })
  })
  return starting
}

function validClock({ cues, duration, sampleRate }) {
  return sampleRate === 44100 && Number.isFinite(duration) && Array.isArray(cues) &&
    cues[0]?.[0] === 0 && cues.every(([start, text], i) => Number.isFinite(start) &&
      start < duration && (!i || start > cues[i - 1][0]) && typeof text === 'string' && text.trim())
}

async function request(endpoint, payload) {
  const fallback = { ok: false, fallback: true }
  if (process.env.WEREWOLF_TTS_DISABLED === '1') return fallback
  try {
    const base = process.env.WEREWOLF_TTS_URL
    if (!base) await start()
    const response = await fetch((base || local).replace(/\/$/, '') + endpoint, {
      signal: AbortSignal.timeout(payload ? Number(process.env.WEREWOLF_TTS_TIMEOUT_MS || 60000) : 3000),
      ...(payload && {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload)
      })
    })
    if (!response.ok) throw new Error('语音服务返回 ' + response.status)
    const data = await response.json()
    if (!data.ok) throw new Error('语音服务不可用')
    if (payload && !validClock(data)) throw new Error('语音字幕时钟无效')
    return data
  } catch (error) {
    console.warn('语音降级为字幕，' + error.message)
    return fallback
  }
}

export const health = () => request('/health')
export const synthesize = payload => request('/synthesize', payload)

export async function stop() {
  if (!child) return
  const proc = child
  const closed = once(proc, 'close')
  proc.kill('SIGTERM')
  const timer = setTimeout(() => proc.kill('SIGKILL'), 5000)
  try { await closed } finally { clearTimeout(timer) }
}
