import { submit } from '../web/js/protocol.js'
import { parsePayload } from './json.js'
import { compilePrompts, emotions } from './prompts.js'

function normalize(choice) {
  if (!choice || typeof choice !== 'object' || Array.isArray(choice)) return null
  // 保留多余键交给 submit 拒绝，不能靠删字段把多选修成单选。
  const value = { ...choice }
  for (const key of ['action', 'target', 'text']) {
    if (typeof value[key] === 'string') value[key] = value[key].trim()
  }
  if (typeof value.target === 'string' && /^[0-9]+$/.test(value.target)) value.target = Number(value.target)
  return value
}

function explain(turn, choice) {
  if (!choice?.action) return '缺少唯一的 choice.action，请只交一个动作。'
  const options = turn.choices.filter(c => c.action === choice.action)
  if (!options.length) return '本次没有这个动作，请从本回合选项中选择。'
  if (options[0].target && !Number.isInteger(choice.target)) return '此动作须指定一个整数座号 target。'
  if (options[0].target && !options.some(c => c.target === choice.target)) {
    return '所选座号不在本次动作的合法目标中。' + (turn.reason || '')
  }
  if (choice.action === '发言' && (typeof choice.text !== 'string' || !choice.text)) return '发言正文不能为空。'
  return '选择包含多余字段或多个目标，请只交动作和该动作必需的字段。'
}

function review(kind, role, choice) {
  if (choice.action !== '发言') return
  const text = choice.text.replace(/\[[\w-]+\]|\s/g, '')
  if (/作为(?:一个|一名)?(?:AI|人工智能|语言模型)|我是(?:一个)?AI|(?:系统|根据)提示词|作为大语言模型/i.test(text)) {
    return '请留在牌局中，用本席口吻表达，删掉关于模型或系统的说明。'
  }
  if (role === '狼人' && ['speak', 'pk', 'campaign', 'focus'].includes(kind) &&
      /(?:^|[，。！？；、])(?:其实|没错|说实话)?我(?:就|确实)?是(?:一匹)?狼人|(?:^|[，。！？；、])(?:昨晚我|我昨晚|昨夜我|我昨夜)刀了/.test(text)) {
    return '请避免直接说出狼身份或真实刀法，换成可信的公开辩解。'
  }
  if (kind === 'speak' && text.length <= 15 &&
      /^(?:嗯|啊|好|吧|随便|我不知道|不知道|没啥说的|没什么好说的|过|听大家的|都行|无所谓|没意见|[。！？…，])+$/.test(text)) {
    return '请补一个具体疑点或站边理由，想放弃发言可以直接选“过”。'
  }
}

// 只接已核验身份和回合的本人答复。修辞建议与非法退回分开，合法的“过”立即锁定。
export function qualityGate(turn, raw, { role, attempts = turn.attempts || 0, rewritten = false } = {}) {
  if (!turn.choices.length) throw new Error('无资格者没有提交回合')
  if (raw === undefined) return { pending: true }
  let data
  try { data = parsePayload(raw) } catch { /* 明确提交了无法解析的答卷 */ }
  const choice = normalize(data?.choice)
  const result = submit(turn, choice, attempts)
  if (result.fallback) return result
  if (result.error) return { ...result, error: explain(turn, choice) }
  result.monologue = typeof data.monologue === 'string' ? data.monologue.trim() : ''
  result.tags = Array.isArray(data.tags) ? data.tags.filter(t => typeof t === 'string' && t.trim())
    .slice(0, 2).map(t => t.trim().slice(0, 10)) : []
  result.voice_emotion = emotions.includes(data.voice_emotion) ? data.voice_emotion : '中性'
  if (!rewritten && attempts < 2) {
    const rewrite = review(turn.kind, role, choice)
    if (rewrite) result.rewrite = rewrite
  }
  return result
}

// invoke 与路由器的 invoke(seatId, request) 同形。进程故障向上抛出，绝不折算为非法选择。
export async function decide(context, invoke) {
  const { turn, private: { role } } = context
  const ask = async feedback => {
    const response = await invoke(turn.seat, compilePrompts(context, feedback))
    return qualityGate(turn, response.data, { role, attempts: feedback.attempts, rewritten: !!feedback.rewrite })
  }
  let result = await ask({ attempts: turn.attempts || 0 })
  while (result.error) result = await ask(result)
  if (!result.rewrite) return result
  // 合法初稿始终可用。润色失败、未交或多交都不消耗规则纠错次数。
  const { rewrite, ...original } = result
  try {
    const edited = await ask({ rewrite, draft: original.choice.text })
    return edited.choice ? edited : original
  } catch { return original }
}
