import { invokeCLI } from './common.js'

let wechatTail = Promise.resolve()

// 微信登录模式复用单次轮换的 refreshToken，串行调用以防并发触发 AuthRefresh 重放吊销；
// 显式启用静态 API Key（WEREWOLF_CODEBUDDY_USE_API_KEY=1）时直接并发。
async function withWeChatSerial(signal, work) {
  if (process.env.WEREWOLF_CODEBUDDY_USE_API_KEY === '1') return work()
  signal?.throwIfAborted()
  const prev = wechatTail
  let release
  const next = new Promise(resolve => { release = resolve })
  wechatTail = prev.then(() => next, () => next)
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
    return await work()
  } finally {
    release()
  }
}

export function invoke(request) {
  return withWeChatSerial(request.signal, () =>
    invokeCLI('codebuddy', request, ({ exec, model, effort, schema, systemPrompt, userPrompt }) =>
      exec(['-p', '--model', model, '--effort', effort, '--tools', 'StructuredOutput', '--max-turns', '5',
        '--no-session-persistence', '--output-format', 'json', '--json-schema', schema,
        '--system-prompt', systemPrompt], userPrompt)))
}
