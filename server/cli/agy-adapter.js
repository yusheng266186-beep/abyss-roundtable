import { createSerialGate, invokeCLI, reportedSettings } from './common.js'

// agy 通道保持单并发与轻冷却，防止多席同发冲击本地网关。
const withAgyGate = createSerialGate({
  envKey: 'WEREWOLF_AGY_COOLDOWN_MS',
  defaultCooldownMs: 800
})

function extractAgyMeta(raw) {
  let sessionId, usage
  const settings = {}
  for (const line of raw.split(/\r?\n/)) {
    try {
      const row = JSON.parse(line)
      if (row?.event === 'init' || row?.event === 'result') {
        Object.assign(settings, reportedSettings(row), reportedSettings(row.init ?? row.result))
      }
      if (row?.event === 'init') sessionId ||= row.conversation_id || row.init?.conversation_id
      if (row?.event === 'result' && row.result) {
        sessionId ||= row.result.conversation_id
        if (row.result.usage) usage = row.result.usage
      }
    } catch { /* 忽略非 JSON 行 */ }
  }
  return { ...settings, sessionId: typeof sessionId === 'string' && sessionId ? sessionId : undefined, usage }
}

export function invoke(request) {
  return withAgyGate(request.signal, () =>
    invokeCLI('agy', request, async ({ exec, model, effort, prompt, userPrompt, schemaFile, timeoutMs, sessionId }) => {
      const content = sessionId ? userPrompt : prompt
      const line = JSON.stringify({ event: 'user', message: { content } }) + '\n'
      const args = []
      if (sessionId) args.push('--resume', sessionId)
      args.push('--model', model, '--effort', effort, '--input-format', 'stream-json',
        '--output-format', 'stream-json', '--json-schema', schemaFile, '--disable-slash-commands',
        '--print-timeout', timeoutMs > 0 ? Math.ceil(timeoutMs / 1000) + 's' : '0s')
      const raw = await exec(args, line)
      return { raw, ...extractAgyMeta(raw) }
    }))
}
