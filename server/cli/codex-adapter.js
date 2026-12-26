import { mkdir, readFile, realpath, rmdir, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { execute, invokeCLI } from './common.js'

export const poolScript = () => process.env.CODEX_POOL_SCRIPT ||
  join(homedir(), '.gemini/config/skills/codex-commander/scripts/codex-account-pool.py')
export const lockPath = () => process.env.CODEX_LOCK_DIR || '/tmp/codex-commander.lock'

let tail = Promise.resolve()

export function withCodexLock(task, { lockDir = lockPath(), timeoutMs = 180000 } = {}) {
  const run = tail.then(async () => {
    const deadline = performance.now() + timeoutMs
    let acquired = false
    while (!acquired) {
      try {
        await mkdir(lockDir, { mode: 0o700 })
        acquired = true
      } catch (error) {
        if (error.code !== 'EEXIST') throw error
        const remaining = deadline - performance.now()
        if (remaining <= 0) throw new Error('等待整机 Codex 锁超时')
        await wait(Math.min(250, remaining))
      }
    }
    const pid = join(lockDir, 'pid')
    try {
      await writeFile(pid, String(process.pid), { flag: 'wx' })
      return await task()
    } finally {
      await unlink(pid).catch(error => { if (error.code !== 'ENOENT') throw error })
      await rmdir(lockDir)
    }
  })
  tail = run.catch(() => {})
  return run
}

async function pool(args, alternate, timeoutMs) {
  const call = flags => execute(process.env.CODEX_POOL_PYTHON || 'python3',
    [poolScript(), ...flags], { timeoutMs })
  // 本机旧版使用 --json 和 mark-limited，仅参数确实不兼容时切换。
  try { return await call(args) } catch (error) {
    if (error.code !== 'ARGS') throw error
    return call(alternate)
  }
}

async function selectSlot(timeoutMs) {
  const report = JSON.parse(await pool(['select', '--format', 'json'], ['select', '--json'], timeoutMs))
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
  return readFile(output, 'utf8').catch(error => {
    if (error.code === 'ENOENT') return stdout
    throw error
  })
}

export function invoke(request) {
  return withCodexLock(async () => {
    const slot = await selectSlot(request.timeoutMs)
    try {
      return await invokeCLI('codex', request, options => runSlot(slot.home, options))
    } catch (error) {
      if (error.code === 'LIMIT' && slot.label) {
        await pool(['cooldown', slot.label], ['mark-limited', slot.label, '--json'], request.timeoutMs)
      }
      throw error
    }
  }, request)
}
