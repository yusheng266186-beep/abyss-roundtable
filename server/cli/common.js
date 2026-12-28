import { spawn } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { delimiter, join, resolve } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { failure, finalPayload, transportError } from '../json.js'

export const binaries = {
  codex: '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex',
  agy: join(homedir(), '.local/bin/agy'),
  codebuddy: join(homedir(), '.local/bin/codebuddy'),
  doubao: join(homedir(), '.local/bin/doubao')
}
export function binary(name) {
  const configured = process.env[name.toUpperCase() + '_BIN']
  if (configured) return configured
  for (const dir of (process.env.PATH || '').split(delimiter).filter(Boolean)) {
    const path = resolve(dir, name)
    try { accessSync(path, constants.X_OK); return path } catch { /* 查找下一目录 */ }
  }
  return binaries[name]
}

export function childEnv(service, extra = {}) {
  const allowed = { codex: ['CODEX_HOME'], doubao: ['DOUBAO_CLI_NO_UPDATE_CHECK'] }
  const useCbKey = process.env.WEREWOLF_CODEBUDDY_USE_API_KEY === '1'
  const env = {}
  for (const key of new Set([...Object.keys(process.env), ...Object.keys(extra)])) {
    const allowCb = service === 'codebuddy' && /^CODEBUDDY_\w+$/.test(key) &&
      (useCbKey || !/^CODEBUDDY_(?:API_KEY|AUTH_TOKEN)$/.test(key))
    if (/^(PATH|HOME|LANG|TMPDIR|USER|LOGNAME|SHELL|LC_\w+)$/.test(key) || allowed[service]?.includes(key) ||
        allowCb ||
        service === 'tts' && /^(WEREWOLF_TTS_\w+|WEREWOLF_REPLAY_ROOT|HF_HOME|HF_HUB_CACHE|HF_HUB_OFFLINE)$/.test(key)) {
      env[key] = extra[key] ?? process.env[key]
    }
  }
  if (service === 'codebuddy' && !env.CODEBUDDY_INTERNET_ENVIRONMENT) {
    env.CODEBUDDY_INTERNET_ENVIRONMENT = 'internal'
  }
  return env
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
      if (/unrecognized arguments|invalid choice|unknown (?:option|command)/i.test(detail)) error.code = 'ARGS'
      reject(error)
    })
  })
}

export async function invokeCLI(provider, request, run) {
  const { model, effort = 'high', systemPrompt = '', userPrompt = '', jsonSchema,
    timeoutMs = 0, cwd, signal } = request
  signal?.throwIfAborted()
  const start = performance.now()
  const folder = await mkdtemp(join(tmpdir(), 'werewolf-'))
  try {
    const schema = JSON.stringify(jsonSchema)
    const schemaFile = join(folder, 'schema.json')
    if (provider === 'codex' || provider === 'agy') await writeFile(schemaFile, schema, { mode: 0o600 })
    const raw = await run({
      model, effort, schema, schemaFile, output: join(folder, 'answer.json'),
      systemPrompt, userPrompt, prompt: systemPrompt + '\n\n' + userPrompt, timeoutMs,
      exec: (args, input, env) => execute(binary(provider), args, { cwd: cwd || folder, timeoutMs, input, env, provider, signal })
    })
    const data = finalPayload(raw, provider)
    return { raw, data, durationMs: Math.round(performance.now() - start), provider, model }
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}
