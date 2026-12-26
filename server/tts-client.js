import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { childEnv } from './cli/common.js'

const script = fileURLToPath(new URL('./tts_daemon.py', import.meta.url))
const python = fileURLToPath(new URL('../../tts-voice-test/.venv/bin/python', import.meta.url))
const local = 'http://127.0.0.1:3911'
const fallback = { ok: false, fallback: true }

function validClock({ cues, duration, sampleRate }) {
  return sampleRate === 44100 && Number.isFinite(duration) && Array.isArray(cues) &&
    cues[0]?.[0] === 0 && cues.every(([start, text], i) => Number.isFinite(start) &&
      start < duration && (!i || start > cues[i - 1][0]) && typeof text === 'string' && text.trim())
}

export function createTTSClient(root = process.env.WEREWOLF_REPLAY_ROOT) {
  let child, starting, secret, closed, ready
  const terminate = () => child?.kill('SIGKILL')

  function start() {
    if (starting) return starting
    secret = randomBytes(32).toString('hex')
    const env = childEnv('tts', { WEREWOLF_TTS_TOKEN: secret, ...(root && { WEREWOLF_REPLAY_ROOT: root }) })
    const bin = process.env.WEREWOLF_TTS_PYTHON || process.env.TTS_PYTHON || (existsSync(python) ? python : 'python3')
    const proc = child = spawn(bin, ['-u', script], { env, stdio: ['ignore','pipe','pipe'] })
    process.once('exit', terminate)
    closed = new Promise(resolve => proc.once('close', resolve))
    starting = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('语音预热超时'))
        terminate()
      }, Number(process.env.WEREWOLF_TTS_START_TIMEOUT_MS || 30000))
      proc.stderr.resume()
      const lines = createInterface({ input: proc.stdout })
      lines.on('line', line => {
        if (!line.startsWith('{')) return
        let status
        try { status = JSON.parse(line) } catch { return }
        if (status.ready) {
          clearTimeout(timer)
          ready = true
          resolve()
        }
      })
      proc.once('error', reject)
      proc.once('close', () => {
        clearTimeout(timer)
        process.off('exit', terminate)
        ready = false
        child = starting = secret = undefined
        reject(new Error('语音服务已退出'))
      })
    })
    return starting
  }

  async function request(endpoint, payload, signal) {
    if (process.env.WEREWOLF_TTS_DISABLED === '1') return fallback
    try {
      const base = process.env.WEREWOLF_TTS_URL
      signal?.throwIfAborted()
      if (!base && !ready) {
        // 预热尚未完成时本局没有入队。停局只取消本次等待，保留共享模型。
        const warmup = start()
        if (!signal) await warmup
        else {
          const exit = Promise.withResolvers()
          const abort = () => exit.reject(signal.reason)
          signal.addEventListener('abort', abort, { once: true })
          try { await Promise.race([warmup, exit.promise]) }
          finally { signal.removeEventListener('abort', abort) }
        }
      }
      signal?.throwIfAborted()
      const key = base ? process.env.WEREWOLF_TTS_TOKEN : secret
      if (!key) throw new Error('语音服务缺少密钥')
      const timeout = AbortSignal.timeout(endpoint === '/synthesize' ?
        Number(process.env.WEREWOLF_TTS_TIMEOUT_MS || 90000) : 3000)
      const response = await fetch((base || local).replace(/\/$/, '') + endpoint, {
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout, redirect: 'error',
        headers: { 'X-TTS-Token': key, 'Content-Type': 'application/json' },
        ...(payload && { method: 'POST', body: JSON.stringify(payload) })
      })
      if (!response.ok) throw new Error('语音服务返回 ' + response.status)
      const data = await response.json()
      if (!data.ok || endpoint === '/synthesize' && !validClock(data)) throw new Error('语音服务或字幕时钟无效')
      return data
    } catch (error) {
      if (!signal?.aborted) console.warn('语音降级为字幕，' + error.message)
      return fallback
    }
  }

  async function stop() {
    if (!child) return
    child.kill('SIGTERM')
    const timer = setTimeout(terminate, 5000)
    try { await closed } finally { clearTimeout(timer) }
  }
  async function cancel(gameId) {
    if (!ready && !process.env.WEREWOLF_TTS_URL) return
    const result = await request('/cancel', { gameId })
    if (!result.ok && child) await stop()
  }
  return { health: () => request('/health'), cancel, stop,
    synthesize: (payload, { signal } = {}) => request('/synthesize', payload, signal) }
}

export const { health, synthesize, cancel, stop } = createTTSClient()
