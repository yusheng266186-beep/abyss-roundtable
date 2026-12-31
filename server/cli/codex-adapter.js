import { lstat, mkdir, readFile, realpath, rmdir, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { checkEvents } from '../json.js'
import { execute, invokeCLI, processGone, reportedSettings } from './common.js'

export const poolScript = () => process.env.CODEX_POOL_SCRIPT ||
  join(homedir(), '.gemini/config/skills/codex-commander/scripts/codex-account-pool.py')
export const lockPath = () => process.env.CODEX_LOCK_DIR || '/tmp/codex-commander.lock'

let tail = Promise.resolve()

// 回收者先互斥，再复核原目录和进程。保留旧版纯数字 pid，绝不按等待时长抢锁。
async function reapLock(dir) {
  const pidFile = join(dir, 'pid')
  const guard = dir + '.reaping'
  try {
    const info = await lstat(dir)
    if (!info.isDirectory() || !(await lstat(pidFile)).isFile()) return false
    const pid = Number(await readFile(pidFile, 'utf8'))
    if (!processGone(pid)) return false
    await mkdir(guard, { mode: 0o700 })
    try {
      const current = await lstat(dir)
      if (info.ino !== current.ino || info.dev !== current.dev ||
          Number(await readFile(pidFile, 'utf8')) !== pid || !processGone(pid)) return false
      await unlink(join(dir, 'createdAt')).catch(error => { if (error.code !== 'ENOENT') throw error })
      await unlink(pidFile)
      await rmdir(dir)
      return true
    } finally { await rmdir(guard) }
  } catch (error) {
    if (['ENOENT', 'EEXIST'].includes(error.code)) return false
    throw error
  }
}

export function withCodexLock(task, { lockDir = lockPath(), timeoutMs = 0, signal } = {}) {
  if (signal?.aborted) return Promise.reject(signal.reason)
  const previous = tail
  const deadline = Number.isFinite(timeoutMs) && timeoutMs > 0 ? performance.now() + timeoutMs : null
  const expired = () => new Error('等待整机 Codex 锁超时')
  let queueError
  const run = previous.then(async () => {
    if (queueError) throw queueError
    let acquired = false
    while (!acquired) {
      signal?.throwIfAborted()
      if (deadline !== null && performance.now() >= deadline) throw expired()
      try {
        await mkdir(lockDir, { mode: 0o700 })
        acquired = true
      } catch (error) {
        if (error.code !== 'EEXIST') throw error
        if (await reapLock(lockDir)) continue
        const delay = deadline === null ? 250 : Math.min(250, deadline - performance.now())
        if (delay <= 0) throw expired()
        await wait(delay, undefined, { signal })
      }
    }
    const pid = join(lockDir, 'pid'), created = join(lockDir, 'createdAt')
    const owner = await lstat(lockDir)
    try {
      await writeFile(pid, String(process.pid), { flag: 'wx' })
      await writeFile(created, new Date().toISOString(), { flag: 'wx' })
      signal?.throwIfAborted()
      return await task()
    } finally {
      const current = await lstat(lockDir).catch(error => { if (error.code !== 'ENOENT') throw error })
      if (current?.ino === owner.ino && current.dev === owner.dev && await readFile(pid, 'utf8') === String(process.pid)) {
        await unlink(created).catch(error => { if (error.code !== 'ENOENT') throw error })
        await unlink(pid)
        await rmdir(lockDir)
      }
    }
  })
  tail = run.catch(() => {})
  if (!signal && deadline === null) return run
  // 尚在进程内排队的调用可以立即退出，已持锁的调用须等 finally 归还锁。
  return new Promise((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = deadline === null ? undefined : setTimeout(() => {
      queueError = expired()
      reject(queueError)
    }, timeoutMs)
    signal?.addEventListener('abort', cancel, { once: true })
    previous.then(() => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
    })
    run.then(resolve, reject)
  })
}

async function pool(args, alternate, { timeoutMs, signal }) {
  const call = flags => execute(process.env.CODEX_POOL_PYTHON || 'python3',
    [poolScript(), ...flags], { timeoutMs, signal })
  // 本机旧版使用 --json 和 mark-limited，仅参数确实不兼容时切换。
  try { return await call(args) } catch (error) {
    if (error.code !== 'ARGS' || !alternate) throw error
    return call(alternate)
  }
}

async function isolatedSlot(slot) {
  const home = slot.codex_home ?? slot.CODEX_HOME
  if (typeof home !== 'string' || !isAbsolute(home)) return null
  const isolated = await realpath(home).catch(error => {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error
  })
  if (!isolated || !(await stat(isolated)).isDirectory()) return null
  const global = join(homedir(), '.codex')
  if (isolated === await realpath(global).catch(() => global)) return null
  return { home: isolated, label: slot.label }
}

async function selectSlot(request) {
  const report = JSON.parse(await pool(['select', '--format', 'json'], ['select', '--json'], request))
  const slot = report.selected ?? report
  const selected = slot.eligible !== false && await isolatedSlot(slot)
  if (!selected) throw new Error('无健康隔离槽位，禁止使用全局账号目录')
  return selected
}

function isHealthySlot(slot, tried, minHourly = 1) {
  const q = slot?.quota
  return slot?.label && slot.eligible !== false && !tried.has(slot.label) && !slot.excluded && !slot.cooldown_until_cst &&
    !slot.cooldown && !slot.cooldown_until && !q?.rate_limit_reached_type && q?.ordinary_usage_allowed !== false &&
    (q?.hourly_remaining ?? 1) >= minHourly && (q?.weekly_remaining ?? 1) > 0 &&
    !/禁用|黑名单|冷却|排除/.test(slot.ineligible_reason || '')
}

async function stickySlot(request, label, tried, drain) {
  if (!label || tried.has(label)) return null
  try {
    const { slots } = JSON.parse(await pool(['status', '--json'], null, request))
    const candidate = slots?.find(s => s.label === label)
    if (!candidate) return null
    const minHourly = drain ? 1 : 20
    if (!isHealthySlot(candidate, tried, minHourly)) return null
    return await isolatedSlot(candidate)
  } catch {
    return null
  }
}

async function drainSlot(request, tried) {
  try {
    const report = JSON.parse(await pool(['select', '--min-hourly', '1', '--json'], null, request))
    const slot = report.selected ?? report
    if (isHealthySlot(slot, tried, 1)) {
      const selected = await isolatedSlot(slot)
      if (selected) return selected
    }
  } catch (error) {
    // 池脚本无候选时非零退出。超时、取消和协议错误仍交给上层。
    if (!['EXIT', 'LIMIT'].includes(error.code)) throw error
  }
  // status 只列白名单。放宽余量门槛，保留账号禁用、冷却和官方限额。
  const { slots } = JSON.parse(await pool(['status', '--json'], null, request))
  const candidates = slots.filter(s => s.quota && isHealthySlot(s, tried, 1))
  candidates.sort(({ quota: a }, { quota: b }) =>
    (b.hourly_remaining ?? 1) - (a.hourly_remaining ?? 1) ||
    (b.weekly_remaining ?? 1) - (a.weekly_remaining ?? 1))
  for (const candidate of candidates) {
    const slot = await isolatedSlot(candidate)
    if (slot) return slot
  }
  return null
}

function extractCodexMeta(stdout) {
  let sessionId, usage
  const settings = {}
  for (const line of stdout.split(/\r?\n/)) {
    try {
      const row = JSON.parse(line)
      Object.assign(settings, reportedSettings(row))
      if (row?.thread_id) sessionId ||= row.thread_id
      else if (row?.session_id) sessionId ||= row.session_id
      if (row?.usage) usage = row.usage
    } catch { /* 忽略非 JSON 行 */ }
  }
  return { ...settings, sessionId: typeof sessionId === 'string' && sessionId ? sessionId : undefined, usage }
}

async function runSlot(slot, { exec, model, effort, prompt, userPrompt, fullPrompt, schemaFile, output }, resumeId) {
  const args = resumeId
    ? ['exec', 'resume', resumeId, '-m', model, '--effort', effort, '--ignore-user-config',
      '--disable', 'multi_agent', '--disable', 'multi_agent_v2', '--strict-config',
      '--skip-git-repo-check', '--web-search', 'disabled', '--output-schema',
      schemaFile, '-o', output, '--json', '-']
    : ['exec', '-m', model, '--effort', effort, '--ignore-user-config',
      '--disable', 'multi_agent', '--disable', 'multi_agent_v2', '--strict-config', '--no-subagents',
      '--skip-git-repo-check', '-s', 'read-only', '--web-search', 'disabled', '--output-schema',
      schemaFile, '-o', output, '--json', '-']
  const stdin = resumeId ? userPrompt : (fullPrompt || prompt)
  const stdout = await exec(args, stdin, { CODEX_HOME: slot.home })
  checkEvents(stdout)
  const file = await stat(output).catch(error => {
    if (error.code === 'ENOENT') throw new Error('模型尚未交卷')
    throw error
  })
  if (file.size > 2 * 1024 * 1024) throw new Error('模型终稿超出读取上限')
  const raw = await readFile(output, 'utf8')
  return { raw, ...extractCodexMeta(stdout), slotLabel: slot.label }
}

export function invoke(request) {
  return withCodexLock(async () => {
    const drain = process.env.WEREWOLF_CODEX_DRAIN_ALL === '1'
    const tried = new Set()
    const sticky = request.sessionId && request.preferredSlot
      ? await stickySlot(request, request.preferredSlot, tried, drain)
      : null
    let resumeId = sticky ? request.sessionId : undefined
    let slot = sticky || (drain ? await drainSlot(request, tried) : await selectSlot(request))
    while (slot) {
      try {
        // 换槽或无可用粘滞槽时自动以全量 prompt 新建会话，避免丢前情。
        const activeResume = resumeId && slot.label === request.preferredSlot ? resumeId : undefined
        const reqForCall = activeResume ? request : { ...request, sessionId: undefined }
        const result = await invokeCLI('codex', reqForCall, options => runSlot(slot, options, activeResume))
        if (request.sessionId && !activeResume) result.rebuilt = true
        return result
      } catch (error) {
        if (['AUTH','ARGS','UNSUPPORTED'].includes(error.code)) throw error
        if (error.code !== 'LIMIT') {
          // 粘滞 resume 因旧线程缺失等非限额原因失败时，原地用全量 prompt 重建新线程一次。
          if (resumeId && slot.label === request.preferredSlot && !request.signal?.aborted) {
            resumeId = undefined
            continue
          }
          throw error
        }
        if (!slot.label) throw error
        resumeId = undefined
        if (!drain) {
          await pool(['cooldown', slot.label], ['mark-limited', slot.label, '--json'], request)
          throw error
        }
        tried.add(slot.label)
        await pool(['mark-limited', slot.label, '--json'], ['cooldown', slot.label], request)
        slot = await drainSlot(request, tried)
      }
    }
    throw Object.assign(new Error('全部 Codex 隔离槽位已达限额或不可用'), { code: 'LIMIT' })
  }, request)
}
