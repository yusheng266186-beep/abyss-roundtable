import { mkdir, readFile, realpath, rmdir, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { checkEvents } from '../json.js'
import { execute, invokeCLI } from './common.js'

export const poolScript = () => process.env.CODEX_POOL_SCRIPT ||
  join(homedir(), '.gemini/config/skills/codex-commander/scripts/codex-account-pool.py')
export const lockPath = () => process.env.CODEX_LOCK_DIR || '/tmp/codex-commander.lock'

let tail = Promise.resolve()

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
        const delay = deadline === null ? 250 : Math.min(250, deadline - performance.now())
        if (delay <= 0) throw expired()
        await wait(delay, undefined, { signal })
      }
    }
    const pid = join(lockDir, 'pid')
    try {
      await writeFile(pid, String(process.pid), { flag: 'wx' })
      signal?.throwIfAborted()
      return await task()
    } finally {
      await unlink(pid).catch(error => { if (error.code !== 'ENOENT') throw error })
      await rmdir(lockDir)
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

async function drainSlot(request, tried) {
  const available = slot => {
    const q = slot.quota
    return slot.label && !tried.has(slot.label) && !slot.excluded && !slot.cooldown_until_cst &&
      !slot.cooldown && !slot.cooldown_until && !q?.rate_limit_reached_type && q?.ordinary_usage_allowed !== false &&
      (q?.hourly_remaining ?? 1) > 0 && (q?.weekly_remaining ?? 1) > 0
  }
  try {
    const report = JSON.parse(await pool(['select', '--min-hourly', '1', '--json'], null, request))
    const slot = report.selected ?? report
    if (slot.eligible !== false && available(slot)) {
      const selected = await isolatedSlot(slot)
      if (selected) return selected
    }
  } catch (error) {
    // 池脚本无候选时非零退出。超时、取消和协议错误仍交给上层。
    if (!['EXIT', 'LIMIT'].includes(error.code)) throw error
  }
  // status 只列白名单。放宽余量门槛，保留账号禁用、冷却和官方限额。
  const { slots } = JSON.parse(await pool(['status', '--json'], null, request))
  const candidates = slots.filter(s => s.quota && available(s) &&
    !/禁用|黑名单|冷却|排除/.test(s.ineligible_reason))
  candidates.sort(({ quota: a }, { quota: b }) =>
    (b.hourly_remaining ?? 1) - (a.hourly_remaining ?? 1) ||
    (b.weekly_remaining ?? 1) - (a.weekly_remaining ?? 1))
  for (const candidate of candidates) {
    const slot = await isolatedSlot(candidate)
    if (slot) return slot
  }
  return null
}

async function runSlot(home, { exec, model, effort, prompt, schemaFile, output }) {
  const stdout = await exec(['exec', '-m', model, '--effort', effort, '--ignore-user-config',
    '--disable', 'multi_agent', '--disable', 'multi_agent_v2', '--strict-config', '--no-subagents',
    '--skip-git-repo-check', '-s', 'read-only', '--web-search', 'disabled', '--output-schema',
    schemaFile, '-o', output, '--json', '-'], prompt, { CODEX_HOME: home })
  checkEvents(stdout)
  const file = await stat(output).catch(error => {
    if (error.code === 'ENOENT') throw new Error('模型尚未交卷')
    throw error
  })
  if (file.size > 2 * 1024 * 1024) throw new Error('模型终稿超出读取上限')
  return readFile(output, 'utf8')
}

export function invoke(request) {
  return withCodexLock(async () => {
    const drain = process.env.WEREWOLF_CODEX_DRAIN_ALL === '1'
    const tried = new Set()
    let slot = drain ? await drainSlot(request, tried) : await selectSlot(request)
    while (slot) {
      try {
        return await invokeCLI('codex', request, options => runSlot(slot.home, options))
      } catch (error) {
        if (error.code !== 'LIMIT' || !slot.label) throw error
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
