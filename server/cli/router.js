import { constants } from 'node:fs'
import { access, readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { EFFORTS, preset } from '../../web/js/protocol.js'
import { binaries, binary, createSerialGate, domesticKey, isolatedIntlHome } from './common.js'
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

export function seatRoutes(name) {
  return roster.seats.find(s => s.model === name) ?? roster.extraModels?.[name]
}

const modelName = value => typeof value === 'string' && /^[\p{L}\d][\p{L}\d ._:-]{0,95}$/u.test(value) ? value : null

// 终局与复盘只投影原有执行归属。落盘审计字段不进入帧。
export function executionOf(reply) {
  if (!reply?.actualProvider || !reply.actualModel) return
  const { actualProvider, actualModel, fallbackUsed, crossModelSubstituted, effectiveEffort, polish } = reply
  return { actualProvider: modelName(actualProvider), actualModel: modelName(actualModel),
    fallbackUsed: !!fallbackUsed, crossModelSubstituted: !!crossModelSubstituted,
    effectiveEffort: EFFORTS.includes(effectiveEffort) ? effectiveEffort : null, ...(polish && { polish: true }) }
}

function tokenCounts(usage) {
  if (!usage) return
  const counts = {
    inputTokens: usage.inputTokens ?? usage.input_tokens ?? usage.prompt_tokens ?? usage.promptTokenCount,
    cachedTokens: usage.cachedTokens ?? usage.cached_input_tokens ?? usage.cache_read_input_tokens ??
      usage.cache_read_tokens ?? usage.prompt_tokens_details?.cached_tokens ?? usage.cachedContentTokenCount,
    outputTokens: usage.outputTokens ?? usage.output_tokens ?? usage.completion_tokens ?? usage.candidatesTokenCount
  }
  const fields = Object.entries(counts).filter(([, n]) => Number.isSafeInteger(n) && n >= 0)
  if (fields.length) return Object.fromEntries(fields)
}

function sessionState(reply, request) {
  const previous = request.session?.sessionId
  const resumeRequested = reply.resumeRequested ?? !!previous
  const resumeConfirmed = resumeRequested && !reply.rebuilt && reply.resumeConfirmed !== false &&
    !!previous && previous === reply.sessionId
  const sessionMode = !request.persistSession || !reply.sessionId ? 'stateless'
    : resumeConfirmed ? 'resumed' : previous || request.session?.rebuild || reply.rebuilt ? 'rebuilt' : 'created'
  return { sessionMode, resumeRequested, resumeConfirmed }
}

export function auditExecution(reply, request, attempt, validationCode, polish) {
  const base = executionOf(reply)
  if (!base) return
  const usage = tokenCounts(reply.usage)
  return { ...base, ...(polish && { polish: true }), attempt, ...sessionState(reply, request),
    durationMs: Number.isFinite(reply.durationMs) && reply.durationMs >= 0 ? Math.round(reply.durationMs) : null,
    validationCode, requestedEffort: EFFORTS.includes(reply.requestedEffort) ? reply.requestedEffort : base.effectiveEffort,
    reportedEffort: EFFORTS.includes(reply.reportedEffort) ? reply.reportedEffort : null,
    requestedModel: modelName(reply.requestedModel ?? reply.actualModel), reportedModel: modelName(reply.reportedModel),
    ...(usage && { usage }) }
}

export function createRouter({ executors = {}, lockDir, strictModelOnly = false } = {}) {
  // 同一路由器的主备也共享厂商队列，避免别席切热备时撞上该厂商的主请求。
  const gates = new Map(Object.keys(adapters).map(name => [name, createSerialGate()]))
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
    return gates.get(provider)(request.signal, () => provider === 'codex' && executors.codex
      ? withCodexLock(() => run(options), options) : run(options))
  }

  async function invoke(seatId, request) {
    const seat = request.seatRoute ? seatRoutes(request.seatRoute) : roster.seats[seatId - 1]
    if (!seat?.primary || !Number.isInteger(seatId) || !roster.seats[seatId - 1]) throw new RangeError('席号不存在')
    const errors = []
    const sameRoute = seat.primary.provider === seat.backup.provider && seat.primary.model === seat.backup.model
    const strict = strictModelOnly || request.strictModelOnly
    const plan = request.polish ? [seat.primary] : [seat.primary, seat.primary]
    if (!request.polish && (!strict || (seat.backup.canonicalModel ?? seat.backup.model) === seat.primary.model)) {
      plan.push(seat.backup)
    }
    const triedResume = new Set()
    let resumeRequested = false
    for (let i = 0; i < plan.length; i++) {
      const route = plan[i]
      const routeKey = route.provider + ':' + route.model
      const useSession = !triedResume.has(routeKey)
      const resumed = !!(useSession && request.session?.sessionId && request.session.provider === route.provider &&
        request.session.model === route.model)
      resumeRequested ||= resumed
      request.signal?.throwIfAborted()
      try {
        const start = performance.now()
        const result = await call(route, request, { useSession })
        if (result?.data === undefined) throw new Error('模型尚未交卷')
        const actualModel = result.reportedModel || result.actualModel || result.model || route.model
        const actualProvider = result.actualProvider || result.provider || route.provider
        const identity = actualModel === route.model ? route.canonicalModel ?? actualModel : actualModel
        const crossModelSubstituted = identity !== seat.primary.model || result.crossModelSubstituted === true
        if (strict && crossModelSubstituted) throw Object.assign(Error('执行型号与本席不符'), { code: 'UNSUPPORTED' })
        const effort = request.effort ?? route.effort ?? roster.effort
        const resumeConfirmed = resumed && !result.rebuilt && result.resumeConfirmed !== false &&
          result.sessionId === request.session.sessionId
        // 仅发送了增量却收到陌生线程，不能视为全量重建。下一回合须从完整战况开始。
        const sessionId = resumed && !resumeConfirmed && !result.rebuilt ? undefined : result.sessionId
        const state = sessionState({ sessionId, resumeRequested, resumeConfirmed, rebuilt: result.rebuilt }, request)
        return { ...result, sessionId, ...state, provider: actualProvider, model: route.model, actualProvider, actualModel,
          requestedEffort: effort, effectiveEffort: effort, requestedModel: route.model,
          reportedModel: result.reportedModel ?? null, reportedEffort: result.reportedEffort ?? null,
          durationMs: result.durationMs ?? Math.round(performance.now() - start),
          fallbackUsed: route === seat.backup, crossModelSubstituted }
      } catch (error) {
        request.signal?.throwIfAborted()
        const fastFailover = FAST_FAILOVER_CODES.has(error.code)
        if (fastFailover && sameRoute) throw error
        errors.push(error)
        // 仅对当前这条续话失败的路由禁用二次续话，改用全量自愈；不影响热备通道复用自身会话。
        if (useSession) triedResume.add(routeKey)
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
