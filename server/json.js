import { isDeepStrictEqual } from 'node:util'
import { ACTIONS } from '../web/js/protocol.js'

// JSON.parse 会静默覆盖同名字段。逐对象检查答卷，包含转义书写的键。
function uniqueJSON(text) {
  const data = JSON.parse(text)
  const stack = []
  for (const [token] of text.matchAll(/"(?:\\.|[^"\\])*"\s*:?|[{}]/g)) {
    if (token === '{') stack.push(new Set())
    else if (token === '}') stack.pop()
    else if (token.endsWith(':')) {
      const key = JSON.parse(token.slice(0,-1))
      const keys = stack.at(-1)
      if (keys.has(key)) throw SyntaxError('答卷字段重复')
      keys.add(key)
    }
  }
  return data
}

// 只容忍首尾简短说明与围栏。首个开括号到最后一个闭括号必须整体可解析。
export function parsePayload(raw) {
  if (typeof raw !== 'string') return raw
  const text = raw.trim()
  try { return uniqueJSON(text) } catch (error) {
    const first = text.search(/[{\[]/)
    const last = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'))
    if (first < 0 || first > 100 || last < first || text.length - last > 101 ||
        /[{}\[\]"]/.test(text.slice(0, first) + text.slice(last + 1)) || transportError(text.slice(0, first))) throw error
    return uniqueJSON(text.slice(first, last + 1))
  }
}

const limit = /\b429\b|(?:usage|rate|quota)[ _-]*limit|too many requests|quota (?:exceeded|exhausted)|insufficient_quota|resource_exhausted|\b12153\b|risk[_ -]?control|额度(?:已用尽|不足)|请求过于频繁|超出限额|频率限制|访问频率|(?:触发)?风控|限流/i
const auth = /invalid[_ -]api[_ -]key|\b401\b|authentication (?:failed|required)|not logged in|unauthorized|session site mismatch|认证失败|未登录|登录已过期|凭证失效/i
const unsupported = /unsupported[_ -]model|model[_ -]not[_ -](?:found|supported|available)|模型不存在|不支持(?:该|此)?模型/i
const args = /unexpected arguments?|unrecognized arguments?|invalid choice|unknown (?:option|command)/i
const context = /context[_ -](?:length|window)[_ -]exceeded|maximum context length/i
const failed = /^(?:fatal|error|failed|请求失败|认证失败)[:： ]|\b401\b|authentication (?:failed|required)|not logged in|timed? out|connection refused/i
export const failure = detail => {
  const code = limit.test(detail) ? 'LIMIT'
    : auth.test(detail) ? 'AUTH'
    : unsupported.test(detail) ? 'UNSUPPORTED'
    : args.test(detail) ? 'ARGS'
    : context.test(detail) ? 'CONTEXT'
    : 'EXIT'
  return Object.assign(new Error('模型执行失败'), { code })
}
export const transportError = detail => limit.test(detail) || auth.test(detail) || unsupported.test(detail) || args.test(detail) || context.test(detail) || failed.test(detail.trim())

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

const historyTypes = new Set(['message', 'user', 'assistant', 'reasoning', 'function_call', 'function_call_result',
  'function_call_output', 'tool_use', 'tool_result', 'file-history-snapshot', 'summary', 'compact_boundary', 'session', 'status'])

export const historyEvent = row => historyTypes.has(row?.type)

function checkEvent(row) {
  if (row?.choice !== undefined || historyEvent(row)) return
  if (row?.event === 'error' || row?.type === 'turn.failed') throw failure(JSON.stringify(row))
  if (row?.is_error || row?.error || ['error','turn.failed','failed'].includes(row?.type) ||
      ['error','ERROR'].includes(row?.status) || row?.success === false ||
      typeof row?.message === 'string' && !row.type && !row.event && transportError(row.message)) throw failure(JSON.stringify(row))
}

function answer(value) {
  try {
    const data = parsePayload(value)
    return data && typeof data === 'object' ? data : null
  } catch { return null }
}

// 说明里只提到动作名不算提交。报名、留选和各环节的默认动作无需目标。
const standalone = new Set([...Object.values(ACTIONS).map(([, pass]) => pass), '参选', '留选'])
function completeChoice(choice) {
  if (!choice?.action) return false
  if (choice.action === '发言') return typeof choice.text === 'string' && choice.text.trim()
  return standalone.has(choice.action) || Number.isInteger(choice.target)
}

// 普通解释可带示例字段。仅核对完整的选择或复盘，不能从回显中挑选一份替换正式提交。
function conflicts(draft, value) {
  const echo = answer(value)
  if (Array.isArray(echo)) return echo.some(item => conflicts(draft, item))
  if (completeChoice(echo?.choice)) return !isDeepStrictEqual(echo.choice, draft.choice)
  if (echo?.speech && echo.lessons) return !isDeepStrictEqual(echo, draft)
  if (echo || typeof value !== 'string' || !/"(?:choice|speech)"\s*:/.test(value)) return false
  // 说明中夹有多份对象时逐份查冲突，忽略字符串内的括号和转义。
  let depth = 0, start = 0, quoted = false
  for (let i = 0; i < value.length; i++) {
    const ch = value[i]
    if (quoted && ch === '\\') i++
    else if (depth && ch === '"') quoted = !quoted
    else if (!quoted && ch === '{' && depth++ === 0) start = i
    else if (!quoted && ch === '}' && depth && --depth === 0) {
      const item = answer(value.slice(start, i + 1))
      if (item && conflicts(draft, item)) return true
    }
  }
  return false
}

export function finalPayload(raw, provider) {
  // Codex 的 -o 文件就是终稿，不能把其中的字段解释成执行事件。
  if (provider === 'codex') return answer(raw)
  const isCodeBuddy = provider === 'codebuddy' || provider === 'codebuddy-intl'
  const source = (provider === 'doubao' ? raw.replace(/^[ \t]*\[cli-chat\].*$/gm, '') : raw).trim()
  if (!source) return null
  let rows
  try {
    const parsed = parsePayload(source)
    rows = isCodeBuddy && Array.isArray(parsed) ? parsed : [parsed]
  } catch {
    try { rows = source.split(/\r?\n/).filter(line => line.trim()).map(line => uniqueJSON(line)) }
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
      if (isCodeBuddy && historyEvent(row)) continue
      checkEvent(row)
      if (isCodeBuddy && row.type === 'result' && row.structured_output != null) {
        const draft = row.structured_output
        if (typeof draft !== 'object' || Array.isArray(draft)) return null
        // CodeBuddy CLI 在先输出文本草稿后追调 StructuredOutput、以及 --resume 续话未发新文本时，
        // 都会在 row.result 中保留工具前草稿或前序回合的历史文本；此时以官方校验捕获的 structured_output 为准。
        finals.push(draft)
        continue
      }
      if ((isCodeBuddy || provider === 'agy') && 'structured_output' in row && row.structured_output != null) {
        // CodeBuddy 的普通说明文本不是第二份结构化答案。
        if (isCodeBuddy && answer(row.result)) return null
        finals.push(answer(row.structured_output))
        continue
      }
      if (provider === 'agy' && 'response' in row && !('result' in row)) {
        finals.push(answer(row.response))
        continue
      }
      if ('result' in row) {
        const result = row.result
        finals.push(answer(provider === 'doubao' && result && typeof result === 'object' &&
          typeof result.content === 'string' ? result.content : result))
        continue
      }
      if (['system','init','usage','turn.started','turn.completed','progress','事件'].includes(row.type)) continue
    }
    finals.push(row)
  }
  if (!finals.length) throw new Error('模型尚未交卷')
  return finals.length === 1 && finals[0] && typeof finals[0] === 'object' && !Array.isArray(finals[0]) ? finals[0] : null
}
