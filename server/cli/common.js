import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { parsePayload } from '../json.js'

export const binaries = {
  codex: '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex',
  agy: '/Users/yusheng/.local/bin/agy',
  codebuddy: '/Users/yusheng/.local/bin/codebuddy',
  doubao: '/Users/yusheng/.local/bin/doubao'
}
export const binary = name => process.env[name.toUpperCase() + '_BIN'] || binaries[name]

const limited = /\b429\b|usage[ _-]*limit|rate[ _-]*limit exceeded|额度已用尽/i

// 不经过外壳。超时终止整组，等实际关闭才允许下一次调用。
export function execute(bin, args, { cwd, env, input = '', timeoutMs = 180000 }) {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, { cwd, env: { ...process.env, ...env }, detached: true })
    let stdout = '', stderr = '', expired = false
    proc.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk })
    proc.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk })
    const killGroup = () => {
      if (!proc.pid) return
      try { process.kill(-proc.pid, 'SIGKILL') } catch { proc.kill('SIGKILL') }
    }
    process.once('exit', killGroup)
    proc.stdin.on('error', error => { if (error.code !== 'EPIPE') killGroup() })
    proc.stdin.end(input)
    const timer = setTimeout(() => {
      expired = true
      killGroup()
    }, timeoutMs)
    proc.once('error', reject)
    proc.once('close', code => {
      clearTimeout(timer)
      process.off('exit', killGroup)
      if (expired) return reject(Object.assign(new Error('命令行进程超时'), { code: 'ETIMEDOUT' }))
      if (code === 0) return resolve(stdout)
      // 异常只对内区分限额与参数版本，避免把私有原文、账号或令牌传到日志。
      const detail = stderr + '\n' + stdout
      const reason = limited.test(detail) ? 'LIMIT'
        : /unrecognized arguments|invalid choice|unknown (?:option|command)/i.test(detail) ? 'ARGS' : 'EXIT'
      reject(Object.assign(new Error('命令行进程退出 ' + code), { code: reason }))
    })
  })
}

export async function invokeCLI(provider, request, run) {
  const { model, effort = 'high', systemPrompt = '', userPrompt = '', jsonSchema,
    timeoutMs = 180000, cwd } = request
  const start = performance.now()
  const folder = await mkdtemp(join(tmpdir(), 'werewolf-'))
  try {
    const schema = JSON.stringify(jsonSchema)
    const schemaFile = join(folder, 'schema.json')
    if (provider === 'codex' || provider === 'agy') await writeFile(schemaFile, schema, { mode: 0o600 })
    const raw = await run({
      model, effort, schema, schemaFile, output: join(folder, 'answer.json'),
      systemPrompt, userPrompt, prompt: systemPrompt + '\n\n' + userPrompt, timeoutMs,
      exec: (args, input, env) => execute(binary(provider), args, { cwd: cwd || folder, timeoutMs, input, env })
    })
    let data
    try { data = parsePayload(raw) } catch (error) {
      if (limited.test(raw)) error.code = 'LIMIT'
      throw error
    }
    if (!data || typeof data !== 'object') throw new Error('模型未返回结构化结果')
    return { raw, data, durationMs: Math.round(performance.now() - start), provider, model }
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}
