import { createSerialGate, invokeCLI } from './common.js'

// 豆包 CLI 严格单并发并加冷却间隔，避免多席并发触发账号风控。
const withDoubaoGate = createSerialGate({
  envKey: 'WEREWOLF_DOUBAO_COOLDOWN_MS',
  defaultCooldownMs: 2500
})

function extractDoubaoMeta(raw) {
  const cleaned = raw.replace(/^[ \t]*\[cli-chat\].*$/gm, '').trim()
  for (const line of cleaned.split(/\r?\n/).reverse()) {
    try {
      const row = JSON.parse(line)
      const sessionId = row?.session_id || row?.conversation_id
      if (typeof sessionId === 'string' && sessionId) return { sessionId, usage: row.usage }
    } catch { /* 忽略非 JSON 行 */ }
  }
  return {}
}

export function invoke(request) {
  return withDoubaoGate(request.signal, () =>
    invokeCLI('doubao', request, async ({ exec, model, effort, prompt, userPrompt, schema, sessionId }) => {
      const args = []
      if (sessionId) args.push('--resume', sessionId)
      args.push('--model', model, '--effort', effort, '--output-format', 'json', '-p', '-')
      const payload = (sessionId ? userPrompt : prompt) +
        '\n请只返回一份符合以下结构的 JSON，不加围栏或解释。\n' + schema
      const raw = await exec(args, payload, { DOUBAO_CLI_NO_UPDATE_CHECK: '1' })
      return { raw, ...extractDoubaoMeta(raw) }
    }))
}
