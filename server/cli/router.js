import { constants } from 'node:fs'
import { access, readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { preset } from '../../web/js/protocol.js'
import { binaries, binary, domesticKey, isolatedIntlHome } from './common.js'
import { invoke as codex, withCodexLock, poolScript, lockPath } from './codex-adapter.js'
import { invoke as agy } from './agy-adapter.js'
import { invoke as codebuddy } from './codebuddy-adapter.js'
import { invoke as codebuddyIntl } from './codebuddy-intl-adapter.js'
import { invoke as doubao } from './doubao-adapter.js'

export const roster = JSON.parse(await readFile(new URL('../../config/roster.json', import.meta.url)))
const defaults = preset(12)
if (roster.judgeVoice !== defaults.judgeVoice || roster.seats.length !== defaults.n ||
    defaults.seats.some(({ id, model, voice, gender, coat }, i) => {
      const seat = roster.seats[i]
      return seat.id !== id || seat.model !== model || seat.voice !== voice || seat.gender !== gender || seat.coat !== coat
    })) throw new Error('席位与前端契约不一致')

export const adapters = Object.freeze({ codex, agy, codebuddy, 'codebuddy-intl': codebuddyIntl, doubao })
const markers = {
  agy: '.gemini/antigravity-cli/antigravity-oauth-token',
  codebuddy: '.codebuddy/storage.json',
  doubao: 'Library/Application Support/doubao_cli/doubao-cli-pc-login/account'
}
const exists = (path, mode) => access(path, mode).then(() => true, () => false)
const present = path => stat(path).then(s => s.isFile() && s.size > 0, () => false)
async function hasNonEmptyEntry(dir) {
  try {
    const names = await readdir(dir)
    for (const name of names) {
      if (await present(join(dir, name))) return true
    }
    return false
  } catch { return false }
}
async function hasCodeBuddyIntlAuth() {
  const base = join(isolatedIntlHome(), '.codebuddy')
  return await present(join(base, 'storage.json')) || await hasNonEmptyEntry(join(base, 'local_storage'))
}
const FAST_FAILOVER_CODES = new Set(['LIMIT', 'AUTH', 'UNSUPPORTED', 'ARGS'])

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

// 只有执行归属可以进入录像，绝不复制原始输出、账号槽、工作目录或线程号。
export function executionOf(reply) {
  if (!reply?.actualProvider || !reply.actualModel) return
  const { actualProvider, actualModel, fallbackUsed, crossModelSubstituted, effectiveEffort } = reply
  return { actualProvider, actualModel, fallbackUsed, crossModelSubstituted, effectiveEffort }
}

export function createRouter({ executors = {}, lockDir } = {}) {
  const call = (route, request, { useSession = false } = {}) => {
    const { provider, model } = route
    const session = request.session
    const canResume = useSession && session?.sessionId &&
      session.provider === provider && session.model === model
    const base = { ...request }
    delete base.session
    delete base.resumePrompt
    const options = {
      timeoutMs: roster.timeoutMs,
      ...base,
      ...(canResume && request.resumePrompt ? request.resumePrompt : null),
      model,
      lockDir,
      effort: request.effort ?? route.effort ?? roster.effort,
      ...(session?.cwd ? { cwd: session.cwd } : null),
      ...(request.persistSession ? { persistSession: true } : null),
      ...(canResume ? {
        sessionId: session.sessionId,
        preferredSlot: session.slotLabel,
        fullSystemPrompt: request.systemPrompt,
        fullUserPrompt: request.userPrompt,
        fullPrompt: (request.systemPrompt || '') + '\n\n' + (request.userPrompt || '')
      } : { sessionId: undefined, preferredSlot: undefined })
    }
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
    const sameRoute = seat.primary.provider === seat.backup.provider && seat.primary.model === seat.backup.model
    const plan = request.polish ? [seat.primary] : [seat.primary, seat.primary, seat.backup]
    const triedResume = new Set()
    for (let i = 0; i < plan.length; i++) {
      const route = plan[i]
      const routeKey = route.provider + ':' + route.model
      const useSession = !triedResume.has(routeKey)
      request.signal?.throwIfAborted()
      try {
        const result = await call(route, request, { useSession })
        if (result?.data === undefined) throw new Error('模型尚未交卷')
        const actualModel = result.model || route.model
        const actualProvider = result.provider || route.provider
        const identity = actualModel === route.model ? route.canonicalModel ?? actualModel : actualModel
        return { ...result, provider: actualProvider, model: actualModel, actualProvider, actualModel,
          effectiveEffort: request.effort ?? route.effort ?? roster.effort,
          fallbackUsed: route === seat.backup, crossModelSubstituted: identity !== seat.primary.model }
      } catch (error) {
        request.signal?.throwIfAborted()
        const fastFailover = FAST_FAILOVER_CODES.has(error.code)
        if (fastFailover && sameRoute) throw error
        errors.push(error)
        // 仅对当前这条续话失败的路由禁用二次续话，改用全量自愈；不影响热备通道复用自身会话。
        if (useSession) triedResume.add(routeKey)
        const resumed = useSession && request.session?.sessionId && request.session.provider === route.provider &&
          request.session.model === route.model
        // 热备已是最后一跳。续话失效时只追加一次同路全量重建。
        if (resumed && !fastFailover && i === plan.length - 1 && !request.polish) plan.push(route)
        // 鉴权失败、限额/风控、不支持模型或参数不兼容时，零二次重试立刻切备用通道。
        if (fastFailover && i === 0 && !request.polish) i = 1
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
      else if (provider === 'codebuddy-intl') status.authMarker = await hasCodeBuddyIntlAuth().catch(() => false)
      else status.authMarker = (provider === 'codebuddy' && domesticKey()) || await present(join(homedir(), markers[provider]))
      if (activeProbe && executable) {
        const route = roster.seats.find(s => s.primary.provider === provider)?.primary
          ?? roster.seats.find(s => s.backup.provider === provider)?.backup
          ?? Object.values(roster.extraModels || {}).find(s => s.primary.provider === provider)?.primary
        if (route) {
          try {
            const { data } = await call(route, {
              systemPrompt: '只做连通性测试，不使用工具。', userPrompt: '仅返回 {"ok":true}',
              jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } },
                required: ['ok'], additionalProperties: false }, timeoutMs: 30000, signal
            })
            status.probe = data.ok === true
          } catch { status.probe = false }
        }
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
