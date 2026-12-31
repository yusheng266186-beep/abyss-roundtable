import { visibleSpeech, submit } from '../web/js/protocol.js'
import { parsePayload } from './json.js'
import { compilePrompts, emotions } from './prompts.js'

function explain(turn, choice) {
  if (!choice?.action) return '缺少唯一的 choice.action，请只交一个动作。'
  const options = turn.choices.filter(c => c.action === choice.action)
  if (!options.length) return '本次没有这个动作，请从本回合选项中选择。'
  if (options[0].target && !Number.isInteger(choice.target)) return '此动作须指定一个整数座号 target。'
  if (options[0].target && !options.some(c => c.target === choice.target)) {
    return '所选座号不在本次动作的合法目标中。' + (turn.reason || '')
  }
  if (choice.action === '发言' && !visibleSpeech(choice.text)) return '发言正文不能为空。'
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
export function qualityGate(turn, raw, { role, attempts = turn.attempts || 0, rewritten = false, schema } = {}) {
  if (!turn.choices.length) throw new Error('无资格者没有提交回合')
  if (raw === undefined) return { pending: true }
  let data
  try { data = parsePayload(raw) } catch { /* 明确提交了无法解析的答卷 */ }
  const fields = ['choice','monologue','tags','voice_emotion']
  // 正式路由严格核对请求声明的必填项。旧接口可以省略元数据，已给出的字段仍须合法。
  const metadata = data && typeof data === 'object' && !Array.isArray(data) &&
    (!schema || schema.required.every(key => Object.hasOwn(data, key))) &&
    (!('monologue' in data) || typeof data.monologue === 'string') &&
    (!('voice_emotion' in data) || emotions.includes(data.voice_emotion)) &&
    (!('tags' in data) || Array.isArray(data.tags) && data.tags.length >= 1 && data.tags.length <= 2 &&
      data.tags.every(tag => typeof tag === 'string' && tag.replace(/\p{Cf}/gu,'').trim() && [...tag].length <= 10))
  const choice = metadata && Object.keys(data).every(key => fields.includes(key)) ? data.choice : null
  const result = submit(turn, choice, attempts)
  if (result.fallback) return result
  if (result.error) return { ...result, error: data?.choice && !metadata ? '请检查心声、情绪和一至两个短标签的格式。' : explain(turn, choice) }
  result.choice = { ...choice }
  result.monologue = typeof data.monologue === 'string' ? data.monologue.trim() : ''
  result.tags = data.tags?.map(t => t.trim()) || []
  result.voice_emotion = emotions.includes(data.voice_emotion) ? data.voice_emotion : '中性'
  if (!rewritten && attempts < 2) {
    const rewrite = review(turn.kind, role, choice)
    if (rewrite) result.rewrite = rewrite
  }
  return result
}

// invoke 与路由器的 invoke(seatId, request) 同形。进程故障向上抛出，绝不折算为非法选择。
export async function decide(context, invoke, { polish = invoke, lock, buildPrompt = compilePrompts } = {}) {
  const { turn, private: { role } } = context
  let result = { attempts: turn.attempts || 0 }
  do {
    const prompt = buildPrompt(context, result)
    const response = await invoke(turn.seat, prompt)
    if (response?.data === undefined) throw new Error('模型尚未交卷')
    result = qualityGate(turn, response.data, { role, attempts: result.attempts,
      schema: response.actualProvider && prompt.jsonSchema })
  } while (result.error)
  const { rewrite, ...original } = result
  lock?.(original)
  if (rewrite) {
    try {
      const prompt = buildPrompt(context, { rewrite, draft: original.choice.text })
      const response = await polish(turn.seat, { ...prompt, polish: true })
      const edited = qualityGate(turn, response?.data, { role, rewritten: true,
        schema: response?.actualProvider && prompt.jsonSchema })
      if (edited.choice?.action === '发言') original.choice.text = edited.choice.text
    } catch { /* 初稿已经锁定，润色失败不影响本回合 */ }
  }
  return original
}
