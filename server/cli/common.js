import { spawn } from 'node:child_process'
import { accessSync, constants, realpathSync } from 'node:fs'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { delimiter, join, resolve } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { failure, finalPayload, historyEvent, transportError } from '../json.js'
import { EFFORTS } from '../../web/js/protocol.js'

export const binaries = {
  codex: '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex',
  agy: join(homedir(), '.local/bin/agy'),
  codebuddy: join(homedir(), '.local/bin/codebuddy'),
  'codebuddy-intl': join(homedir(), '.local/bin/codebuddy'),
  doubao: join(homedir(), '.local/bin/doubao')
}
export function codebuddyIntlHome() {
  return process.env.CODEBUDDY_INTL_HOME || join(homedir(), '.codebuddy-intl-home')
}
export function binary(name) {
  const configured = process.env[name.toUpperCase().replace(/-/g, '_') + '_BIN']
  if (configured) return configured
  if (name === 'codebuddy-intl') return binary('codebuddy')
  for (const dir of (process.env.PATH || '').split(delimiter).filter(Boolean)) {
    const path = resolve(dir, name)
    try { accessSync(path, constants.X_OK); return path } catch { /* 查找下一目录 */ }
  }
  return binaries[name]
}

export const domesticKey = () => process.env.WEREWOLF_CODEBUDDY_USE_API_KEY === '1' &&
  Boolean(process.env.CODEBUDDY_API_KEY?.trim())

export function isolatedIntlHome() {
  const home = codebuddyIntlHome()
  const canonical = path => {
    try { return realpathSync(path) } catch (error) {
      if (error.code !== 'ENOENT') throw error
      return resolve(path)
    }
  }
  if (canonical(home) === canonical(homedir()) ||
      canonical(join(home, '.codebuddy')) === canonical(join(homedir(), '.codebuddy'))) {
    throw Object.assign(Error('海外通道须使用独立账号目录'), { code: 'AUTH' })
  }
  return home
}

export function childEnv(service, extra = {}) {
  const allowed = { codex: ['CODEX_HOME'], doubao: ['DOUBAO_CLI_NO_UPDATE_CHECK'] }
  const useCbKey = domesticKey()
  const env = {}
  for (const key of new Set([...Object.keys(process.env), ...Object.keys(extra)])) {
    const allowCb = service === 'codebuddy' && useCbKey && key === 'CODEBUDDY_API_KEY'
    if (/^(PATH|HOME|LANG|TMPDIR|USER|LOGNAME|SHELL|LC_\w+)$/.test(key) || allowed[service]?.includes(key) ||
        allowCb ||
        service === 'tts' && /^(WEREWOLF_TTS_\w+|WEREWOLF_REPLAY_ROOT|HF_HOME|HF_HUB_CACHE|HF_HUB_OFFLINE)$/.test(key)) {
      env[key] = extra[key] ?? process.env[key]
    }
  }
  if (service === 'codebuddy') {
    env.CODEBUDDY_INTERNET_ENVIRONMENT = 'internal'
  }
  if (service === 'codebuddy-intl') {
    env.HOME = isolatedIntlHome()
  }
  return env
}

function readCooldownMs(envKey, fallback) {
  const raw = envKey ? process.env[envKey] : undefined
  if (raw === undefined || raw === '') return fallback
  const parsed = Number(raw)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback
}

function sleepAbortable(ms, signal) {
  if (ms <= 0) return Promise.resolve()
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const onAbort = () => { clearTimeout(timer); reject(signal.reason) }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

// 单厂商严格串行排队与防风控冷却门控；尾请求零额外等待，连续请求在下一次启动前补足间隔。
export function createSerialGate({ envKey, defaultCooldownMs = 0, bypass } = {}) {
  let tail = Promise.resolve()
  let lastEndedAt = 0
  return async function withGate(signal, work) {
    if (bypass?.()) return work()
    signal?.throwIfAborted()
    const prev = tail
    let release
    const next = new Promise(resolve => { release = resolve })
    tail = prev.then(() => next, () => next)
    try {
      await new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(signal.reason)
        const onAbort = () => reject(signal.reason)
        signal?.addEventListener('abort', onAbort, { once: true })
        prev.then(() => {
          signal?.removeEventListener('abort', onAbort)
          resolve()
        })
      })
      signal?.throwIfAborted()
      const cooldown = readCooldownMs(envKey, defaultCooldownMs)
      if (cooldown > 0 && lastEndedAt > 0) {
        const remain = cooldown - (Date.now() - lastEndedAt)
        if (remain > 0) await sleepAbortable(remain, signal)
      }
      signal?.throwIfAborted()
      try {
        return await work()
      } finally {
        lastEndedAt = Date.now()
      }
    } finally {
      release()
    }
  }
}

// 只有确定不存在的进程才能回收。权限不足、格式未知或进程号复用时保留。
export function processGone(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false
  try { process.kill(pid, 0) } catch (error) { return error.code === 'ESRCH' }
  return false
}

export async function cleanupOrphans(root = tmpdir()) {
  const dirs = await readdir(root, { withFileTypes: true })
  for (const entry of dirs) {
    const owner = /^arena-(?:sessions|cli)-(\d+)-[A-Za-z0-9]{6}$/.exec(entry.name)
    if (entry.isDirectory() && owner && processGone(Number(owner[1]))) {
      await rm(join(root, entry.name), { recursive: true, force: true })
    }
  }
}

const maxOutput = 2 * 1024 * 1024

// 超时、停局和输出超限都终止整组，等管道与进程实际关闭后再清理锁。
export function execute(bin, args, { cwd, provider, env, input = '', timeoutMs = 0, signal }) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const proc = spawn(bin, args, { cwd, env: childEnv(provider, env), detached: true })
    let stdout = '', stderr = '', fault
    const killGroup = () => {
      if (!proc.pid) return
      try { process.kill(-proc.pid, 'SIGKILL') } catch { proc.kill('SIGKILL') }
    }
    const fail = error => { fault ??= error; killGroup() }
    const capture = (previous, chunk) => {
      if (previous.length + chunk.length <= maxOutput) return previous + chunk
      fail(new Error('命令行输出超限'))
      return previous
    }
    proc.stdout.setEncoding('utf8').on('data', chunk => { stdout = capture(stdout, chunk) })
    proc.stderr.setEncoding('utf8').on('data', chunk => { stderr = capture(stderr, chunk) })
    process.once('exit', killGroup)
    signal?.addEventListener('abort', killGroup, { once: true })
    proc.stdin.on('error', error => { if (error.code !== 'EPIPE') fail(error) })
    proc.stdin.end(input)
    let timer
    if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
      timer = setTimeout(() => fail(Object.assign(new Error('命令行进程超时'), { code: 'ETIMEDOUT' })), timeoutMs)
    }
    proc.once('error', error => { fault ??= error })
    proc.once('close', code => {
      clearTimeout(timer)
      process.off('exit', killGroup)
      signal?.removeEventListener('abort', killGroup)
      if (signal?.aborted || fault) return reject(signal?.reason || fault)
      if (code === 0 && !transportError(stderr)) return resolve(stdout)
      const detail = stderr + '\n' + stdout
      const error = failure(detail)
      reject(error)
    })
  })
}

// 只解析供应商事件外壳。请求值不能冒充供应商对型号、档位或续话的确认。
export function reportedSettings(row) {
  const model = row?.model ?? row?.model_id ?? row?.model_name
  const effort = row?.effort ?? row?.reasoning_effort ?? row?.model_reasoning_effort ?? row?.reasoning?.effort
  return {
    ...(typeof model === 'string' && model && { reportedModel: model }),
    ...(EFFORTS.includes(effort) && { reportedEffort: effort })
  }
}

export function extractCodeBuddyMeta(raw) {
  try {
    let rows
    try { rows = [JSON.parse(raw.trim())].flat() }
    catch { rows = raw.trim().split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line)) }
    rows = rows.filter(row => !historyEvent(row) && !row?.choice)
    const res = rows.findLast(r => r?.type === 'result') || rows.at(-1)
    const sessionId = res?.session_id || rows.find(r => r?.session_id)?.session_id
    return {
      ...Object.assign({}, ...rows.map(reportedSettings)),
      sessionId: typeof sessionId === 'string' && sessionId ? sessionId : undefined,
      usage: res?.usage ?? rows.findLast(r => r?.usage)?.usage
    }
  } catch { return {} }
}

export function invokeCodeBuddy(provider, request) {
  return invokeCLI(provider, request, async ({ exec, model, effort, schema, systemPrompt, userPrompt, sessionId, persistSession }) => {
    const args = ['-p']
    if (sessionId) args.push('--resume', sessionId)
    args.push('--model', model, '--effort', effort, '--tools', 'StructuredOutput', '--max-turns', '5')
    if (!persistSession) args.push('--no-session-persistence')
    args.push('--output-format', 'json', '--json-schema', schema, '--system-prompt', systemPrompt)
    const raw = await exec(args, userPrompt)
    return { raw, ...extractCodeBuddyMeta(raw) }
  })
}

export async function invokeCLI(provider, request, run) {
  const { model, effort = 'high', systemPrompt = '', userPrompt = '', jsonSchema,
    timeoutMs = 0, cwd, signal, sessionId, persistSession = false, fullPrompt,
    fullSystemPrompt, fullUserPrompt } = request
  signal?.throwIfAborted()
  const start = performance.now()
  const folder = await mkdtemp(join(tmpdir(), 'arena-cli-' + process.pid + '-'))
  try {
    const schema = JSON.stringify(jsonSchema)
    const schemaFile = join(folder, 'schema.json')
    if (provider === 'codex' || provider === 'agy') await writeFile(schemaFile, schema, { mode: 0o600 })
    const outcome = await run({
      model, effort, schema, schemaFile, output: join(folder, 'answer.json'),
      systemPrompt, userPrompt, prompt: systemPrompt + '\n\n' + userPrompt,
      fullPrompt: fullPrompt ?? (fullSystemPrompt != null || fullUserPrompt != null
        ? (fullSystemPrompt ?? systemPrompt) + '\n\n' + (fullUserPrompt ?? userPrompt)
        : systemPrompt + '\n\n' + userPrompt),
      fullSystemPrompt: fullSystemPrompt ?? systemPrompt,
      fullUserPrompt: fullUserPrompt ?? userPrompt,
      sessionId, persistSession: !!(persistSession || sessionId), timeoutMs,
      exec: (args, input, env) => execute(binary(provider), args, { cwd: cwd || folder, timeoutMs, input, env, provider, signal })
    })
    const { raw, sessionId: returnedSessionId, slotLabel, usage, reportedModel, reportedEffort } = typeof outcome === 'string'
      ? { raw: outcome } : outcome
    const data = finalPayload(raw, provider)
    const result = { raw, data, durationMs: Math.round(performance.now() - start), provider, model,
      requestedModel: model, requestedEffort: effort, reportedModel: reportedModel ?? null,
      reportedEffort: reportedEffort ?? null, resumeRequested: !!sessionId,
      resumeConfirmed: !!sessionId && returnedSessionId === sessionId }
    if (returnedSessionId) result.sessionId = returnedSessionId
    if (slotLabel) result.slotLabel = slotLabel
    if (usage) result.usage = usage
    return result
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}
