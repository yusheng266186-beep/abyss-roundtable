import { constants } from 'node:fs'
import { access, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { preset } from '../../web/js/protocol.js'
import { binaries, binary } from './common.js'
import { invoke as codex, withCodexLock, poolScript, lockPath } from './codex-adapter.js'
import { invoke as agy } from './agy-adapter.js'
import { invoke as codebuddy } from './codebuddy-adapter.js'
import { invoke as doubao } from './doubao-adapter.js'

export const roster = JSON.parse(await readFile(new URL('../../config/roster.json', import.meta.url)))
const defaults = preset(12)
if (roster.judgeVoice !== defaults.judgeVoice || roster.seats.length !== defaults.n ||
    defaults.seats.some(({ id, model, voice, gender, coat }, i) => {
      const seat = roster.seats[i]
      return seat.id !== id || seat.model !== model || seat.voice !== voice || seat.gender !== gender || seat.coat !== coat
    })) throw new Error('席位与前端契约不一致')

const adapters = { codex, agy, codebuddy, doubao }
const markers = {
  agy: '.gemini/antigravity-cli/antigravity-oauth-token',
  codebuddy: '.codebuddy/storage.json',
  doubao: 'Library/Application Support/doubao_cli/doubao-cli-pc-login/account'
}
const exists = (path, mode) => access(path, mode).then(() => true, () => false)
const present = path => stat(path).then(s => s.isFile() && s.size > 0, () => false)

async function poolStatus(lockDir) {
  const script = poolScript()
  const status = { script: await present(script), busy: await exists(lockDir || lockPath()) }
  try {
    const file = join(dirname(script), '../config/account-pool.json')
    const config = JSON.parse(await readFile(file, 'utf8'))
    const state = await readFile(config.state_file, 'utf8').then(JSON.parse, () => ({}))
    const slots = config.allowed_slots
    const usable = await Promise.all(slots.map(async slot =>
      await present(join(slot.codex_home, 'auth.json')) &&
      !(state.cooldowns?.[slot.label]?.until > Date.now() / 1000)))
    return { ...status, slots: slots.length, available: usable.filter(Boolean).length }
  } catch {
    return { ...status, available: null }
  }
}

export function createRouter({ executors = {}, lockDir } = {}) {
  const call = (route, request) => {
    const { provider, model } = route
    const options = { timeoutMs: roster.timeoutMs, ...request, model, lockDir,
      effort: request.effort ?? route.effort ?? roster.effort }
    const run = executors[provider] || adapters[provider]
    if (provider === 'codex' && executors.codex) return withCodexLock(() => run(options), options)
    return run(options)
  }

  async function invoke(seatId, request) {
    const seat = request.seatRoute
      ? roster.seats.find(s => s.model === request.seatRoute) ?? roster.extraModels?.[request.seatRoute]
      : roster.seats[seatId - 1]
    if (!seat?.primary || !Number.isInteger(seatId) || !roster.seats[seatId - 1]) throw new RangeError('席号不存在')
    const errors = []
    for (const route of request.polish ? [seat.primary] : [seat.primary, seat.primary, seat.backup]) {
      request.signal?.throwIfAborted()
      try {
        const result = await call(route, request)
        if (result?.data === undefined) throw new Error('模型尚未交卷')
        return result
      } catch (error) {
        request.signal?.throwIfAborted()
        if (error.code === 'LIMIT' && seat.primary.provider === seat.backup.provider &&
            seat.primary.model === seat.backup.model) throw error
        errors.push(error)
      }
    }
    // 传输失败没有形成一次提交，由裁判保持原回合待决。
    throw new AggregateError(errors, seatId + '号主备通道均不可用')
  }

  async function healthCheck({ activeProbe = false, signal } = {}) {
    const statuses = await Promise.all(Object.keys(binaries).map(async provider => {
      const path = binary(provider)
      const executable = await exists(path, constants.X_OK) && (await stat(path)).isFile()
      const status = { path, executable }
      if (provider === 'codex') status.pool = await poolStatus(lockDir)
      else status.authMarker = (provider === 'codebuddy' && !!process.env.CODEBUDDY_API_KEY) || await present(join(homedir(), markers[provider]))
      if (activeProbe && executable) {
        const route = roster.seats.find(s => s.primary.provider === provider).primary
        try {
          const { data } = await call(route, {
            systemPrompt: '只做连通性测试，不使用工具。', userPrompt: '仅返回 {"ok":true}',
            jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } },
              required: ['ok'], additionalProperties: false }, timeoutMs: 30000, signal
          })
          status.probe = data.ok === true
        } catch { status.probe = false }
      }
      return [provider, status]
    }))
    return Object.fromEntries(statuses)
  }
  return { invoke, healthCheck }
}

export const { invoke, healthCheck } = createRouter()

export async function runBatch(tasks, maxConcurrency = 4, signal) {
  if (!Number.isInteger(maxConcurrency) || maxConcurrency < 1) throw new RangeError('并发数须为正整数')
  const results = []
  const pending = tasks.entries()
  async function worker() {
    for (const [index, task] of pending) {
      signal?.throwIfAborted()
      results[index] = await task(signal)
    }
  }
  const settled = await Promise.allSettled(Array.from({ length: Math.min(maxConcurrency, tasks.length) }, worker))
  const failed = settled.find(r => r.status === 'rejected')
  if (failed) throw failed.reason
  return results
}
