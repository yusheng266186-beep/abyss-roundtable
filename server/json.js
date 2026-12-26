// 只读最外层文档，字符串中的引号、反斜线与括号不影响配对。
function documents(raw) {
  const source = raw.replace(/^[ \t]*\[cli-chat\][ \t]*(.*)$/gm, (_, line) =>
    line.startsWith('{') && /"(?:result|structured_output|choice)"\s*:/.test(line) ? line : '').trim()
  try { return [JSON.parse(source)] } catch { /* 兼容日志、代码围栏与逐行事件 */ }
  const result = []
  let start, depth = 0, quoted = false, escaped = false
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (!depth && c !== '{' && c !== '[') continue
    if (quoted) {
      if (escaped) escaped = false
      else if (c === '\\') escaped = true
      else if (c === '"') quoted = false
    } else if (c === '"') quoted = true
    else if (c === '{' || c === '[') {
      if (!depth++) start = i
    } else if ((c === '}' || c === ']') && !--depth) {
      try { result.push(JSON.parse(source.slice(start, i + 1))) } catch { /* 忽略非 JSON 日志 */ }
    }
  }
  return result
}

export function parsePayload(raw) {
  const rows = typeof raw === 'string' ? documents(raw) : [raw]
  const envelope = rows.findLast(row => row?.structured_output != null || row?.result != null)
  const last = rows.at(-1)
  if (envelope?.is_error || last?.is_error || last?.error || ['error', 'turn.failed'].includes(last?.type)) {
    throw new Error('模型执行失败')
  }
  const body = envelope?.structured_output ?? envelope?.result
  if (body != null) return typeof body === 'string' ? single(documents(body)) : body
  return single(rows)
}

function single(rows) {
  if (rows.length !== 1) throw new Error('须提交一份完整的 JSON')
  return rows[0]
}
