// 终稿是一个完整文档，正文里的 JSON 片段没有独立的提交资格。
export function parsePayload(raw) {
  if (typeof raw !== 'string') return raw
  const text = raw.trim()
  const fence = /^(```|~~~)(?:json)?\s*\n([\s\S]*?)\n\1$/i.exec(text)
  return JSON.parse(fence ? fence[2] : text)
}

const limit = /\b429\b|(?:usage|rate|quota)[ _-]*limit|too many requests|quota (?:exceeded|exhausted)|insufficient_quota|resource_exhausted|额度(?:已用尽|不足)|请求过于频繁|超出限额/i
const failed = /^(?:fatal|error|failed|请求失败|认证失败)[:： ]|\b401\b|authentication (?:failed|required)|not logged in|timed? out|connection refused/i
export const failure = detail => Object.assign(new Error('模型执行失败'), { code: limit.test(detail) ? 'LIMIT' : 'EXIT' })
export const transportError = detail => limit.test(detail) || failed.test(detail.trim())

// 明确的执行错误与缺失终稿由路由器容灾；终稿即使为空或损坏仍交给裁判纠错。
export function checkEvents(source) {
  for (const line of source.split(/\r?\n/)) {
    let row
    try { row = JSON.parse(line) } catch {
      if (transportError(line)) throw failure(line)
      continue
    }
    checkEvent(row)
  }
}

function checkEvent(row) {
  if (row?.choice !== undefined) return
  if (row?.is_error || row?.error || ['error','turn.failed','failed'].includes(row?.type) ||
      ['error','ERROR'].includes(row?.status) || row?.success === false ||
      row?.message && transportError(String(row.message))) throw failure(JSON.stringify(row))
}

function answer(value) {
  try {
    const data = parsePayload(value)
    return data && typeof data === 'object' ? data : null
  } catch { return null }
}

export function finalPayload(raw, provider) {
  // Codex 的 -o 文件就是终稿，不能把其中的字段解释成执行事件。
  if (provider === 'codex') return answer(raw)
  const source = (provider === 'doubao' ? raw.replace(/^[ \t]*\[cli-chat\][ \t]*(.*)$/gm, (_, line) =>
    line.startsWith('{') ? line : '') : raw).trim()
  if (!source) return null
  let rows
  try {
    const parsed = parsePayload(source)
    rows = provider === 'codebuddy' && Array.isArray(parsed) ? parsed : [parsed]
  } catch {
    try { rows = source.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)) }
    catch {
      if (!/^[{[]/.test(source) && transportError(source)) throw failure(source)
      return null
    }
  }
  const finals = []
  for (const row of rows) {
    if (row && typeof row === 'object' && !('choice' in row)) {
      if (provider === 'agy' && ['init', 'step_update'].includes(row.event)) continue
      if (provider === 'agy' && row.event === 'result' && row.result && typeof row.result === 'object') {
        const res = row.result
        checkEvent(res)
        if ('structured_output' in res && res.structured_output != null) {
          finals.push(answer(res.structured_output))
          continue
        }
        if ('response' in res) {
          finals.push(answer(res.response))
          continue
        }
      }
      checkEvent(row)
      if (provider === 'codebuddy' && ['message', 'user', 'assistant', 'reasoning', 'function_call', 'function_call_result', 'function_call_output', 'tool_use', 'tool_result'].includes(row.type)) continue
      if ((provider === 'codebuddy' || provider === 'agy') && 'structured_output' in row && row.structured_output != null) {
        // CodeBuddy 的普通说明文本不是第二份结构化答案。
        if (provider === 'codebuddy' && answer(row.result)) return null
        finals.push(answer(row.structured_output))
        continue
      }
      if (provider === 'agy' && 'response' in row && !('result' in row)) {
        finals.push(answer(row.response))
        continue
      }
      if ('result' in row) {
        finals.push(answer(row.result))
        continue
      }
      if (['system','init','usage','turn.started','turn.completed','progress','事件'].includes(row.type)) continue
    }
    finals.push(row)
  }
  if (!finals.length) throw new Error('模型尚未交卷')
  return finals.length === 1 && typeof finals[0] === 'object' ? finals[0] : null
}
