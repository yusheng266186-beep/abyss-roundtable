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

export function withCodexLock(task, { lockDir = lockPath(), timeoutMs = 180000, signal } = {}) {
  if (signal?.aborted) return Promise.reject(signal.reason)
  const previous = tail
  const run = previous.then(async () => {
    const deadline = performance.now() + timeoutMs
    let acquired = false
    while (!acquired) {
      signal?.throwIfAborted()
      try {
        await mkdir(lockDir, { mode: 0o700 })
        acquired = true
      } catch (error) {
        if (error.code !== 'EEXIST') throw error
        const remaining = deadline - performance.now()
        if (remaining <= 0) throw new Error('等待整机 Codex 锁超时')
        await wait(Math.min(250, remaining), undefined, { signal })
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
  if (!signal) return run
  // 尚在进程内排队的调用可以立即退出，已持锁的调用须等 finally 归还锁。
  return new Promise((resolve, reject) => {
    const cancel = () => reject(signal.reason)
    signal.addEventListener('abort', cancel, { once: true })
    previous.then(() => signal.removeEventListener('abort', cancel))
    run.then(resolve, reject)
  })
}

async function pool(args, alternate, { timeoutMs, signal }) {
  const call = flags => execute(process.env.CODEX_POOL_PYTHON || 'python3',
    [poolScript(), ...flags], { timeoutMs, signal })
  // 本机旧版使用 --json 和 mark-limited，仅参数确实不兼容时切换。
  try { return await call(args) } catch (error) {
    if (error.code !== 'ARGS') throw error
    return call(alternate)
  }
}

async function selectSlot(request) {
  const report = JSON.parse(await pool(['select', '--format', 'json'], ['select', '--json'], request))
  const slot = report.selected ?? report
  const home = slot.codex_home ?? slot.CODEX_HOME
  if (!home || !isAbsolute(home) || slot.eligible === false) throw new Error('无健康隔离槽位')
  const isolated = await realpath(home)
  const global = join(homedir(), '.codex')
  if (isolated === await realpath(global).catch(() => global)) throw new Error('禁止使用全局账号目录')
  return { home: isolated, label: slot.label }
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
    const slot = await selectSlot(request)
    try {
      return await invokeCLI('codex', request, options => runSlot(slot.home, options))
    } catch (error) {
      if (error.code === 'LIMIT' && slot.label) {
        await pool(['cooldown', slot.label], ['mark-limited', slot.label, '--json'], request)
      }
      throw error
    }
  }, request)
}
