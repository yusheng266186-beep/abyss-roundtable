import { createHash, randomInt, randomUUID } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ACTIONS, EFFORTS, COATS_BY_GENDER, GODS, JUDGE_VOICE, normalizeConfig, VOICES_BY_GENDER, around, dawn,
  describeBallot, describeKnives, hasLastWords, ids, knifeResult, knifeVotes, label, mutual, numbers, plotRounds, project,
  resolveVoiceMode, stripVoiceTags, tally, totals, validate, verdict } from '../web/js/protocol.js'
import { rateMatch } from '../web/js/scoring.js'
import { auditExecution, executionOf, invoke, runBatch, seatRoutes } from './cli/router.js'
import { buildSeatContext, buildSeatTurn } from './memory-barrier.js'
import { compilePrompts, compileSessionPrompts, sessionCursor } from './prompts.js'
import { decide, qualityGate } from './quality-gate.js'
import * as ttsClient from './tts-client.js'
import { DirectorPace } from './director-pace.js'
import { SessionHub } from './session-hub.js'
import { recordAudio, resolveAudioPath } from './recorder.js'
import { createModelMemory, experienceFor } from './model-memory.js'
import { collectPostgame, rememberPostgame } from './postgame-backfill.js'

export { normalizeConfig }

export const INSTINCTS = [
  '高风险豪赌：不甘心打平庸安全牌，嗅到破绽或窗口期时敢押高赔率反常手，哪怕冒着翻车风险也要主动改写节奏。',
  '虚实钓鱼：擅长先抛真假难辨的烟雾弹或反向表态诱对手上钩，观察全场站队与反应后再在关键节点翻牌收网。',
  '强压控场：习惯主动争夺警徽与话语主导权，用果断立场和直接压迫感逼迫对手在压力下露怯，绝不把局面拱手让人。',
  '反常潜行：专挑对手习以为常的盲区下手，不按牌桌公认的常规顺序和默认套路出牌，出其不意打乱各方预判。',
  '大智若愚：喜欢前期示弱装糊涂、刻意隐藏锋芒，让强敌轻视自己、放松戒备，等局势明朗或关键轮次再突然发难收割。',
  '顺水推舟：极少硬碰硬强扭舆论，更擅长借力打力，顺着场上已有的情绪裂缝悄悄添柴加火，把对手不动声色送进包围圈。',
  '逆向拆台：天生不信场上看似最整齐的共识，越是众人一边倒赞同的结论越会反向试探，敢在众人沉默时率先泼冷水拆穿假象。',
  '笑里藏刀：口风温和、表面客气亲近，擅长先顺着对手的话头拉近距离套取真实态度，转头就在投票或关键回合毫不手软地递出致命一击。',
  '以退为进：遭到质疑时不急着辩解自证，反倒敢于主动让步、示弱甚至反问诱敌深入，等对方得意忘形露出更多破绽后再反手反咬。',
  '冷血弃子：眼里只有最终胜负，绝不被面子、过往站边或表面结盟绑架；一旦发现旧盟友成累赘或路线走不通，敢第一时间果断割席止损。',
  '暗度陈仓：嘴上把全场注意力引向一处热闹纷争，暗地里的投票、夜间选择和真实意图却直指另一处要害，擅长声东击西。',
  '借刀杀人：尽量不把自己推到最显眼的火线，更喜欢通过点出某两人的利益冲突，挑动对手之间互相猜忌撕咬，自己坐收渔翁之利。',
  '情绪猎手：比起抠台词里的字面推理，更在意对手说话时的急躁、回避、讨好与突然转弯，擅长顺着人的紧张点和虚荣心精准施压。',
  '以乱取胜：觉得局面越按部就班越容易被强敌算死，擅长在死水一潭的回合故意制造意外变量、模糊立场或抛出两难抉择，从混乱里抢先机。',
  '步步设套：说话从不止步于眼前一轮，习惯先埋下看似随口一提的伏笔或试探问题，专门用来对照后面几轮谁的反应最反常。',
  '孤注一掷：越到悬崖边越冷静大胆，绝不接受温水煮青蛙式的慢性出局；一旦察觉局势滑向劣势，敢用极度反直觉的奇招强行赌翻盘。',
  '借壳诱敌：敢在必要时故意模仿另一种身份的口吻和站位，替真正关键的目标吸引火力、骗出对手底牌，或把敌人引向错误判断。',
  '静水深流：平时惜字如金、不卷入无意义的口水争吵，把情绪和底牌藏得很深；可一旦开口定调或亮出关键一票，就力求一锤定音。',
  '两面押注：不急着在一开场就把自己锁死在单一阵营站队里，擅长同时和不同派系保留回旋余地，看清票型真正倒向哪边再精准下重注。',
  '正面逼宫：最不耐烦打太极和模棱两可的敷衍，喜欢把问题摆到台面上逼特定席位当场二选一，从对方的犹豫与找补里抓出破绽。',
  '反客为主：即便被人点名怀疑或推上风口浪尖，也绝不陷入被动挨打的自证泥潭，而是第一时间调转矛头反控话题，把焦点甩回攻势者身上。',
  '草蛇灰线：极其重视投票细节与弃票动机的微弱信号，擅长把前几轮不起眼的站边小动作串成暗线，冷不防揪出藏在安全区里的真凶。',
  '围魏救赵：当自己或想保的人陷入绝境时，不硬扛正面火力，而是突然另辟战场、抛出更具冲击力的矛盾点，强行转移全场的投票重心。',
  '欲擒故纵：看穿某个可疑目标时不急着当场戳破打草惊蛇，反而故意先给点甜头或暂且放过，放长线看他把同伙和真实意图全带出来再一网打尽。',
  '众口铄金：深知投票胜负靠的是多数人的心理天平而非个人孤勇，擅长用最直白有力的叙事拢住摇摆不定的中间票，把自己的判断变成全场主流。',
  '奇兵突袭：前期行事沉稳得像个普通路人，故意在别人心里建立温顺可预测的印象，只为在最关键的生死节点突然亮出完全相反的犀利一手。',
  '悬崖勒马：极其警惕自我陶醉和一厢情愿的执念，随时准备推翻自己上一轮的假设；只要新票型和临场反应打脸旧判断，敢立刻当众掉头改路。',
  '火中取栗：别人越是躲着不敢碰的烫手山芋，越敢上前接住做文章；擅长在最敏感的冲突核心里反手拿捏筹码，把高危处境变成掌控全场的跳板。',
  '釜底抽薪：不浪费口舌跟对手辩论细枝末节，专门盯着对方整套说法最脆弱的一根支柱猛打，只要抽掉核心立论就让对方的拉票瞬间崩盘。',
  '暗流拉拢：明白孤身难敌众手，发言时特别擅长给摇摆席位递台阶、给潜在盟友留暗号与利益共鸣，悄无声息把散票拧成自己的铁票。'
]

// 无种子时每次独立等概率抽签。有种子的演练复现全部抽签，局号和授权仍独立生成。
export function dealCards(config, seed) {
  let counter = 0
  function draw(limit) {
    if (seed === undefined) return randomInt(limit)
    const max = 2 ** 32
    let value
    do {
      value = createHash('sha256').update(JSON.stringify([seed, counter++])).digest().readUInt32BE()
    } while (value >= max - max % limit)
    return value % limit
  }
  function shuffle(items) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = draw(i + 1)
      const tmp = items[i]
      items[i] = items[j]
      items[j] = tmp
    }
    return items
  }
  function coats(pool, count) {
    const first = shuffle([...pool])
    if (count <= first.length) return first.slice(0, count)
    // 最多六人同一性别。第二轮首款若与上轮末款相同，等概率换到其余位置。
    const next = shuffle([...pool])
    if (next[0] === first.at(-1)) {
      const i = 1 + draw(next.length - 1)
      next[0] = next[i]
      next[i] = first.at(-1)
    }
    return first.concat(next.slice(0, count - first.length))
  }
  const { n, wolves, gods, villagers } = config
  const instinctPool = config.sheriff
    ? INSTINCTS
    : INSTINCTS.map(line => line.replace('争夺警徽与话语主导权', '争夺话语主导权与放逐票权'))
  const deck = shuffle([...Array(wolves).fill('狼人'), ...gods, ...Array(villagers).fill('平民')])
  const roles = Object.fromEntries(ids(n).map(id => [id, deck[id - 1]]))
  const deal = { roles, queue: shuffle(ids(n).filter(id => roles[id] === '狼人')),
    direction: draw(2) ? 1 : -1, first: shuffle(ids(n)), last: shuffle(ids(n)), seating: shuffle(ids(n)) }
  // 追加独立抽签，保留已有种子对应的身份、轮序和模型排座。
  const males = Math.floor(n / 2) + (n % 2 ? draw(2) : 0)
  const drawInstincts = () => {
    const picked = []
    while (picked.length < n) picked.push(...shuffle([...instinctPool]))
    return Object.fromEntries(ids(n).map((id, index) => [id, picked[index]]))
  }
  return { ...deal, genders: shuffle([...Array(males).fill('male'), ...Array(n - males).fill('female')]),
    maleVoices: shuffle([...VOICES_BY_GENDER.male]), femaleVoices: shuffle([...VOICES_BY_GENDER.female]),
    maleCoats: coats(COATS_BY_GENDER.male, males), femaleCoats: coats(COATS_BY_GENDER.female, n - males),
    humanSeat: draw(n) + 1,
    // 末尾无放回洗牌追加本局隐秘博弈倾向，保证单局 12 席互不重复且不扰动前序抽签序列。
    instincts: drawInstincts() }
}

function lightLinks(line, from, alive) {
  const links = []
  const direct = line.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/g, '…')
  const pattern = /(保|相信|金水|怀疑|质疑|踩|查杀|问|对|不信|归票)\s*(\d{1,2})\s*号|(\d{1,2})\s*号\s*(金水|查杀)/g
  for (const sentence of direct.split(/(?<=[。！？!?；;\n])/)) {
    if (/[?？]|如果|假如|假设|要是|倘若|万一|据说|听说|说过|(?:他|她|有人|号)(?:说|认为|声称|喊|报)/.test(sentence)) continue
    for (const hit of sentence.matchAll(pattern)) {
      if (/(?:不|没|未|别|并非|不能|不要|不敢|不太|不再|不会|不是|无法|否认)\s*$/.test(sentence.slice(0, hit.index))) continue
      const to = Number(hit[2] || hit[3])
      if (to !== from && alive.includes(to)) links.push({ from, to,
        tone: ['保','相信','金水'].includes(hit[1] || hit[4]) ? 'gold' : 'red' })
    }
  }
  return links
}

function narration(frame) {
  const { phase, day, line, result, observer: o } = frame
  if (phase === 'night' && o?.fx) {
    if (o.fx === 'knife') return o.target ? '狼队落刀' + o.target + '号。' : '狼队空刀。'
    if (o.fx === 'guard') return '守卫守护' + o.target + '号。'
    if (o.fx === 'inspect') return '预言家查验' + o.target + '号，' + o.inspectResult + '。'
    if (o.fx === 'poison') return '女巫使用毒药，毒杀' + o.target + '号。'
    if (o.fx === 'save' || o.fx === 'clash') return '女巫使用解药救治' + o.target + '号。' + (o.clash ? '同守同救，奶穿。' : '')
    return o.identities[o.source] + o.line
  }
  if (phase === 'dawn') return '第' + day + '天黎明，' + line
  if (phase === 'badge' && frame.badge) return frame.badge + '号当选警长。'
  if (phase === 'reveal') return describeBallot(frame.ballots.at(-1)) + '。' + line
  if (phase === 'end') return result === '和局' ? '本局和局。' : result.slice(0, -1) + '阵营获得胜利。'
  return line
}

// 两轨独立编号。公开录音总用公开序号，夜行只写入导演的 observer。
export const privateNight = frame => frame.phase === 'night' && !!frame.observer?.fx
export function frameVoice(frame, seq, options = {}) {
  const hidden = privateNight(frame)
  if (!hidden && !frame.fx) return
  const { config } = frame
  const speaker = !hidden && frame.speaker || 0
  const file = (hidden ? 'd-' : '') + seq + '-' + speaker + '.wav'
  const seat = (id, text, emotion = '中性') => ({
    text: text === '过' ? '过。' : text, voice: config.seats[id - 1].voice, emotion })
  const dialogue = hidden && (options.rawDialogue || frame.observer.dialogue)
  const content = dialogue ? { segments: dialogue.map(({ id, text }) => seat(id, text, options.emotions?.[id])) }
    : speaker ? seat(speaker, options.rawText || frame.line, options.emotion)
      : { text: narration(frame), voice: config.judgeVoice || JUDGE_VOICE, emotion: '中性' }
  return { file, content }
}

const stopped = Symbol('已停局')
const polls = ['elect', 'vote', 'revote']

function actionSummary(kind, { action, target }, roles) {
  if (action === '发言') return ACTIONS[kind][0]
  if (kind === 'shot') return target ? '开枪带走 ' + target + ' 号' : '放弃开枪'
  if (kind === 'transfer') return target ? '交徽给 ' + target + ' 号' : '撕徽'
  if (!target) return kind === 'knife' ? '弃刀' : action
  const result = kind === 'check' ? (roles[target] === '狼人' ? ' · 狼人' : ' · 好人') : ''
  return action + ' ' + target + ' 号' + result
}

export class GameEngine {
  constructor(options = {}) {
    const { human: requested = 0, seed, preview = false, game = randomUUID() } = options
    const config = normalizeConfig(options.config)
    this.deal = dealCards(config, seed)
    const human = requested === 'random' ? this.deal.humanSeat : requested
    if (!Number.isInteger(human) || human < 0 || human > config.n) throw new RangeError('真人席号无效')
    this.controller = new AbortController()
    this.signal = this.controller.signal
    this.config = config
    this.goal = validate(config).goal
    this.game = game
    this.preview = preview
    this.voiceMode = resolveVoiceMode(options)
    this.voice = this.voiceMode === 'realtime'
    this.postgame = options.postgame ?? options.config?.postgame ?? true
    this.useMemory = options.useMemory ?? options.memory ?? options.config?.memory ?? true
    this.persistentSession = options.persistentSession ?? options.config?.persistentSession ?? true
    this.strictFog = options.strictFog ?? options.config?.strictFog ?? false
    this.strictModelOnly = options.strictModelOnly ?? options.config?.strictModelOnly ?? false
    if (typeof this.strictFog !== 'boolean' || typeof this.strictModelOnly !== 'boolean') throw new RangeError('严格模式开关须为布尔值')
    this.effort = options.effort ?? options.config?.effort ?? 'high'
    if (!EFFORTS.includes(this.effort) || typeof this.persistentSession !== 'boolean') throw new RangeError('思考档位或会话开关无效')
    if (typeof this.postgame !== 'boolean' || typeof this.useMemory !== 'boolean') throw new RangeError('复盘和记忆开关须为布尔值')
    this.seatSessions = new Map()
    this.sessionRoot = null
    this.modelMemory = options.modelMemory || createModelMemory(options)
    this.deferMemory = options.deferMemory
    this.archiveDecisions = options.archiveDecisions
    this.invoke = options.invoke || invoke
    this.tts = options.ttsClient || ttsClient
    this.audioPath = options.audioPath || resolveAudioPath
    const { roles, direction, queue, seating, genders, maleVoices, femaleVoices, maleCoats, femaleCoats, instincts } = this.deal
    const next = { male: 0, female: 0 }
    config.seats = seating.map((participant, i) => {
      const gender = genders[i], index = next[gender]++
      const voice = (gender === 'male' ? maleVoices : femaleVoices)[index]
      const coat = (gender === 'male' ? maleCoats : femaleCoats)[index]
      return { id: i + 1, model: config.seats[participant - 1].model, gender, voice, coat }
    })
    const bottles = config.gods.includes('女巫')
    this.s = { config, roles, direction, queue, instincts, day: 1, alive: ids(config.n), badge: 0, order: [],
      heal: bottles, poison: bottles, stage: [], quiet: 0, history: [], ballots: [], checks: [],
      decisions: [], private_monologue: {}, nights: [], notices: [], batch: null }
    this.records = Array.from({ length: config.n + 1 }, () => [])
    this.thoughts = []
    this.liveNights = []
    this.finaleNights = []
    this.recap = []
    this.failures = new Map()
    this.pace = options.pace || new DirectorPace()
    this.hub = new SessionHub({ game, human, pace: this.pace.state, directorExpected: options.directorExpected, onFrame: options.onFrame,
      atBoundary: () => this.boundary && this.pace.state.waiting && !this.pace.state.buffered,
      getSeat: (id, frame, turn) => this.seatView(id, frame, turn) })
    for (const id of queue) this.remember(id, '狼队裁决顺序 ' + numbers(queue))
  }

  get prefix() { return '第 ' + this.s.day + (this.night ? ' 夜' : ' 天') }
  get potions() { return { heal: this.s.heal, poison: this.s.poison } }
  get fault() {
    const first = this.failures.values().next().value
    return first && { message: first.message, retryable: true }
  }
  retry() {
    if (!this.failures.size) return false
    for (const failure of this.failures.values()) failure.resolve()
    this.failures.clear()
    return true
  }
  stop() {
    if (this.closing) return this.closing
    this.stopped = true
    this.controller.abort(stopped)
    this.pace.stop()
    this.hub.close()
    this.retry()
    // 服务端按局取消会永久封存局号。已判终局只中止本轮请求，留给旧录像补跑。
    const cancel = this.voice && this.hub.channels.public.latest?.phase !== 'end'
    return this.closing = Promise.allSettled([this.done, cancel && this.tts.cancel?.(this.game)])
      .finally(() => this.cleanupSessions())
  }
  cleanupSessions() {
    const root = this.sessionRoot
    this.sessionRoot = null
    this.seatSessions.clear()
    return root ? rm(root, { recursive: true, force: true }).catch(() => {}) : Promise.resolve()
  }
  async ensureSeatSession(id) {
    let entry = this.seatSessions.get(id)
    if (!entry) {
      if (!this.sessionRoot) this.sessionRoot = mkdtempSync(join(tmpdir(), 'arena-sessions-' + process.pid + '-'))
      const cwd = join(this.sessionRoot, 'seat-' + id)
      await mkdir(cwd, { recursive: true, mode: 0o700 })
      entry = { cwd, provider: null, model: null, sessionId: null, slotLabel: null, cursor: null }
      this.seatSessions.set(id, entry)
    }
    return entry
  }
  buildSeatPrompt(id, context, feedback) {
    if (!this.persistentSession) return compilePrompts(context, feedback)
    const entry = this.seatSessions.get(id)
    const day = context.public.day
    if (this.strictFog && day >= 3 && entry?.sessionId && entry.cursor?.day !== day) {
      this.commitSeatSession(id, context, null)
    }
    const prompt = compileSessionPrompts(context, entry?.cursor, feedback, { strictFog: this.strictFog })
    return entry ? { ...prompt, attempts: feedback?.attempts ?? 0, session: { ...entry } } : prompt
  }
  commitSeatSession(id, context, reply) {
    if (!this.persistentSession) return
    const entry = this.seatSessions.get(id)
    if (!entry) return
    if (!reply?.sessionId) {
      Object.assign(entry, { provider: null, model: null, sessionId: null, slotLabel: null, cursor: null, rebuild: true })
      return
    }
    entry.provider = reply.provider ?? entry.provider
    entry.model = reply.model ?? entry.model
    entry.sessionId = reply.sessionId
    entry.rebuild = false
    entry.slotLabel = reply.slotLabel ?? null
    entry.cursor = sessionCursor(context)
  }
  settleSeatSession(id, context, reply, result) {
    if (reply.data === null || result.fallback || result.attempts >= 2) this.commitSeatSession(id, context, null)
    else if (!result.error && !result.pending) this.commitSeatSession(id, context, reply)
  }
  checkActive() {
    if (this.stopped) throw stopped
  }

  call(id, request) {
    this.checkActive()
    const signal = request.polish && request.timeoutMs > 0
      ? AbortSignal.any([this.signal, AbortSignal.timeout(request.timeoutMs)]) : this.signal
    const session = request.session || (this.persistentSession && request.persistSession && this.seatSessions.has(id)
      ? { ...this.seatSessions.get(id) } : undefined)
    const effort = request.effort ?? this.effort
    return this.invoke(id, { ...request, effort, ...(session ? { session } : null),
      strictModelOnly: this.strictModelOnly, seatRoute: this.config.seats[id - 1].model, signal })
  }

  async invokeSeat(id, request) {
    const start = performance.now()
    const reply = await this.call(id, request)
    if (this.strictModelOnly && reply?.crossModelSubstituted) throw Error('严格模式拒绝跨型号代打')
    if (reply?.data === undefined) throw new Error('模型尚未交卷')
    if (!reply.actualProvider) return reply
    return { durationMs: Math.round(performance.now() - start), effectiveEffort: this.effort, ...reply }
  }

  // 在单次请求处挂起，保留本席原提示、纠错次数和已经锁定的同组答卷。
  async requestAI(id, request, context) {
    while (!this.stopped) {
      try {
        const reply = await this.invokeSeat(id, request)
        this.routed ??= !!(reply.actualProvider || reply.provider)
        // 单独调用时在这里验卷。批量决策由 decide 连同重答次数、润色目标一起核验。
        if (context?.turn) {
          const result = qualityGate(context.turn, reply.data, { role: context.private.role, attempts: request.attempts,
            schema: reply.actualProvider && request.jsonSchema })
          this.settleSeatSession(id, context, reply, result)
        }
        return reply
      } catch (error) {
        this.checkActive()
        // 手动重试也从完整上下文重建，不再引用本次请求捕获的过期线程。
        if (request.session?.sessionId) {
          this.commitSeatSession(id, context, null)
          request = { ...request, session: { cwd: request.session.cwd, rebuild: true } }
        }
        const wait = Promise.withResolvers()
        const cause = error.errors?.at(-1)?.code || error.code
        const message = error.message + (cause ? '（' + cause + '）' : '')
        this.failures.set(id, { message, resolve: wait.resolve })
        await wait.promise
      }
    }
    throw stopped
  }

  remember(id, text) { this.records[id].push('第 ' + this.s.day + ' 轮 · ' + text) }

  record(id, kind, choice, note, fallback = false) {
    const s = this.s
    const cleanChoice = choice.action === '发言' ? { ...choice, text: stripVoiceTags(choice.text) || choice.text.trim() } : choice
    const cleanNote = stripVoiceTags(note)
    const decision = { id, day: s.day, kind, choice: cleanChoice, gateFallback: fallback }
    s.decisions.push(decision)
    this.remember(id, ACTIONS[kind][0] + ' · ' + label(cleanChoice))
    if (cleanNote) {
      const notes = s.private_monologue[id] ??= []
      notes.push({ day: s.day, kind, text: cleanNote })
      // 接管只继承已定动作和合法私讯。模型心声留在本人上下文和导演轨。
      if (id === this.hub.human) this.remember(id, '私记 · ' + cleanNote)
    }
    // 单席能力锁定即生效，私屏撤去回合时同时交付本席最新权益和查验。
    if (kind === 'guard') s.guard = choice.target
    if (kind === 'check' && choice.target) {
      const wolf = s.roles[choice.target] === '狼人'
      s.checks.push({ id, day: s.day, target: choice.target, result: wolf ? '查杀' : '金水' })
      this.remember(id, '验狼记录 · ' + label(choice) + '，' + (wolf ? '狼人' : '好人'))
    }
    if (choice.action === '救') s.heal = false
    if (choice.action === '毒') s.poison = false
    if (kind === 'shot') s.batch.shotResolved = true
    return decision
  }

  // 仅在公布幕组装时调用。锁票时的 record 不向导演流水追加任何内容。
  addThought(id, kind, { choice, monologue, tags = [] }, extra = {}) {
    const quote = stripVoiceTags(monologue)?.trim()
    const cleanTags = tags.map(stripVoiceTags).filter(Boolean)
    const detail = { action: actionSummary(kind, choice, this.s.roles),
      ...(quote && { quote }), ...(cleanTags.length && { tags: cleanTags }) }
    if (quote) this.thoughts.push({ id, day: this.s.day, kind, ...detail,
      ...(choice.target && { target: choice.target }), ...extra })
    return detail
  }

  groupNotes(kind, results, votes = Object.keys(results).map(id => ({ id: Number(id) })), extra) {
    const notes = []
    for (const vote of votes) {
      const { id } = vote
      const detail = this.addThought(id, kind, results[id], extra)
      if (detail.quote) notes.push({ ...vote, role: this.s.roles[id], kind, ...detail, ...extra })
    }
    return notes
  }

  seatView(id, frame, turn) {
    const s = this.s
    const role = s.roles[id], alive = s.alive.includes(id)
    let rights = (alive ? '在场' : '已离场') + (s.badge === id ? ' · 持徽' : '')
    let brief
    if (role === '狼人') {
      const others = this.deal.queue.filter(x => x !== id).map(x => x + '号（' + (s.alive.includes(x) ? '在场' : '出局') + '）')
      brief = ['狼同伴：' + (others.join('、') || '无')]
      if (alive) {
        const order = numbers(s.queue.filter(x => s.alive.includes(x)))
        rights += ' · 狼队顺序 ' + order
        brief.push('当前裁决序：' + order)
      }
      if (s.nights.at(-1)?.pack.includes(id)) {
        // 私屏的摘要区可滚动，接话和重投时把最新定案放在首行。
        if (turn?.kind === 'plot' || turn?.kind === 'knife') brief.unshift(...this.packBrief.toReversed())
        else brief.push(...this.packBrief)
      }
    } else if (role === '预言家') {
      brief = s.checks.map(c => '第' + c.day + '夜 ' + c.target + '号 ' + (c.result === '查杀' ? '狼人' : '好人'))
      if (!brief.length) brief.push('尚无查验结果')
    } else if (role === '女巫') {
      const stock = (s.heal ? '解药一瓶' : '解药已用') + ' · ' + (s.poison ? '毒药一瓶' : '毒药已用')
      rights += ' · ' + stock
      brief = [stock]
      if (this.night && s.heal && this.knifeNotice) brief.unshift(this.knifeNotice)
    } else if (role === '守卫') {
      const previous = this.night ? this.lastGuard : s.guard
      rights += ' · 上次' + (s.guard ? '守护 ' + s.guard + ' 号' : '未守护')
      brief = [previous ? '上夜守护：' + previous + '号（' + (this.night ? '本夜' : '下夜') + '禁守）' : '上夜未守']
    } else {
      brief = [rights]
      if (role === '猎人') brief.push(this.gunner === id && !s.batch.shotResolved ? '本批可开枪' :
        alive ? '普通刀死或放逐后可开枪' : '无开枪权')
    }
    const excluded = ['elect','revote','pk'].includes(s.phase) && s.stage.includes(id) ||
      ['campaign','stay'].includes(s.phase) && s.candidates.includes(id)
    brief.push(!alive || excluded ? '无投票权' : s.badge === id && s.phase !== 'elect' ? '放逐票 1.5 票' : '有投票权 · 1 票')
    const seat = { id, role, rights, brief, records: [...this.records[id]] }
    if (role === '女巫') seat.potions = this.potions
    if (turn) seat.turn = turn
    return seat
  }

  publish(title, line, extra = {}) {
    this.s.history.push({ day: this.s.day, title: this.prefix + ' · ' + title, line, ...extra })
  }

  frame(phase, title, line, extra = {}, details = {}) {
    const { config, day, alive, badge, order, direction, quiet, ballots, history, roles } = this.s
    const frame = { v: 2, version: 2, game: this.game, config, voiceMode: this.voiceMode, day, phase, alive, badge, order, direction,
      title, line, quiet, human: this.hub.human, ballots: [...ballots], history: [...history], ...extra }
    const observer = { identities: roles, thoughts: [...this.thoughts], potions: this.potions, ...details }
    const view = project({ ...frame, human: 0, observer }, true)
    observer.role = view.reflectionRole
    // 导演快照与终局公开翻牌分开，后续定案不能改写已经发出的幕。
    if (!frame.human) {
      observer.nights = structuredClone(this.liveNights)
      // 等待时保留旧播放器依赖的逐夜事实，已公布依据仅从心声历史读取。
      if (phase === 'waiting') for (const night of observer.nights) delete night.reasons
    }
    const { fx } = project(frame)
    if (fx) frame.fx = fx
    return { ...frame, observer }
  }

  async voiceFrame(frame, hidden, options) {
    const target = hidden ? frame.observer : frame
    const channel = hidden ? this.hub.channels.director : this.hub.channels.public
    const cue = frameVoice(frame, channel.seq + 1, options)
    if (cue) return recordAudio(target, cue.content, this.game, cue.file, this)
  }

  async show(frame, options = {}) {
    this.checkActive()
    const hidden = privateNight(frame)
    if (hidden) await this.hub.waitForDirector()
    this.checkActive()
    const duration = this.voice ? await this.voiceFrame(frame, hidden, options) : undefined
    this.checkActive()
    const silent = hidden && !this.hub.directorPeeked
    // 仅预演已确定的下一幕。盲猜可接管的边界和真人回合都必须等待。
    const preload = hidden && !silent || !!options.nextAI && (this.hub.directorPeeked || !!this.hub.human)
    await this.pace.show(frame, () => {
      this.boundary = !silent && !frame.thinking && frame.phase !== 'waiting'
      this.hub.publish(frame)
    }, { duration, silent, preload })
    this.boundary = false
    this.checkActive()
    return preload
  }

  nightFrame(details) { return this.frame('night', this.prefix + ' · 暗幕', '天黑了。', {}, details) }
  title(kind) { return kind === 'pk' ? '平票对决' : this.prefix + ' · ' + ACTIONS[kind][0] }

  async ask(kind, actors, preparing = false) {
    this.checkActive()
    const s = this.s, human = this.hub.human
    s.phase = kind
    const ai = actors.filter(id => id !== human)
    const voting = polls.includes(kind)
    // 枪权本身不公开。非票决的推演用无动效的中性幕，防止提前触发发言、报名或交徽。
    if (!preparing && !this.night && kind !== 'shot' && (ai.length || voting)) {
      const extra = voting ? { kind, voters: actors } : {}
      if (ai.length) extra.thinking = { seats: actors, label: '深度推演中' }
      const frame = this.frame(voting ? 'waiting' : 'ready', this.title(kind), voting ? '同时暗投。' : '等待定案。', extra)
      await this.show(frame)
    }
    const contexts = new Map(ai.map(id => {
      const context = buildSeatContext(s, id, { id: randomUUID(), kind })
      const experience = this.experience?.[this.config.seats[id - 1].model]
      if (experience) context.private.experience = experience
      return [id, context]
    }))
    const results = {}
    let pending
    if (actors.includes(human)) {
      const turn = buildSeatTurn(s, human, { id: randomUUID(), kind })
      const base = this.night ? this.nightFrame() : this.frame('turn', this.title(kind), '请' + human + '号定案。')
      pending = this.hub.request(turn, base, (choice, note, fallback) => this.record(human, kind, choice, note, fallback))
    }
    const act = async id => {
      const index = this.records[id].length
      if (this.persistentSession) await this.ensureSeatSession(id)
      const ctx = contexts.get(id)
      let decision
      const executions = []
      results[id] = await decide(ctx, (seat, request) => this.requestAI(seat, request), {
        buildPrompt: (context, feedback) => this.buildSeatPrompt(id, context, feedback),
        polish: (seat, request) => this.invokeSeat(seat, request),
        onValidated: (reply, result, prompt, polish) => {
          this.settleSeatSession(id, ctx, reply, result)
          const code = result.fallback ? 'GATE_FALLBACK' : result.validationCode ?? 'OK'
          const execution = auditExecution(reply, prompt, executions.length + 1, code, polish)
          if (execution) executions.push(execution)
        },
        lock: ({ choice, monologue, fallback }) => {
          this.checkActive()
          decision = this.record(id, kind, choice, monologue, fallback)
          if (executions.length) decision.executions = executions
        }
      })
      // 润色只替换已锁定答卷的正文，接管记录与最终原话保持一致。
      if (results[id].choice.action === '发言') {
        const cleanText = stripVoiceTags(results[id].choice.text) || results[id].choice.text.trim()
        decision.choice.text = cleanText
        this.records[id][index] = '第 ' + s.day + ' 轮 · ' + ACTIONS[kind][0] + ' · ' + cleanText
      }
    }
    // 同厂商按原顺序执行。所有席共用批前快照，等整组与真人全部定案才揭晓。
    const queues = Map.groupBy(ai, id => seatRoutes(this.config.seats[id - 1].model).primary.provider)
    const tasks = Array.from(queues.values(), group => async () => {
      for (const id of group) {
        this.checkActive()
        await act(id)
      }
    })
    // 兼容旧的无厂商接口，沿用四路独立请求。正式 CLI 始终回报实际厂商。
    const batch = this.routed === false ? runBatch(ai.map(id => () => act(id)), 4, this.signal)
      : runBatch(tasks, tasks.length || 1, this.signal)
    const [, input] = await Promise.all([batch, pending])
    this.checkActive()
    if (input) results[human] = input
    const answers = Object.fromEntries(actors.map(id => [id, results[id].choice]))
    return { answers, results }
  }

  async speech(kind, actors) {
    let preparing = false
    for (const [index, id] of actors.entries()) {
      const { results } = await this.ask(kind, [id], preparing)
      const { choice, voice_emotion } = results[id]
      const rawText = choice.action === '发言' ? choice.text : null
      const line = rawText ? (stripVoiceTags(rawText) || label(choice)) : label(choice)
      const extra = { speaker: id, links: lightLinks(line, id, this.s.alive) }
      if (kind === 'focus') extra.pair = actors
      const observer = this.addThought(id, kind, results[id])
      this.publish(ACTIONS[kind][0], line, { speaker: id, links: extra.links })
      const next = actors[index + 1]
      preparing = await this.show(this.frame(kind, this.title(kind), line, extra, observer),
        { emotion: voice_emotion, rawText, nextAI: next && next !== this.hub.human })
    }
  }

  async vote(kind) {
    const s = this.s
    const voters = kind === 'vote' ? s.alive : s.alive.filter(id => !s.stage.includes(id))
    if (!voters.length) return []
    const { answers, results } = await this.ask(kind, voters)
    const ballot = tally(kind, s.alive, answers, s.badge)
    if (kind === 'revote') {
      ballot.changes = ballot.votes.filter(v => s.ballots[0].votes.find(a => a.id === v.id).target !== v.target)
      this.recap.push(this.prefix + ' · 复票 ' + totals(ballot))
    }
    s.ballots.push(ballot)
    if (kind === 'vote' && ballot.leaders.length > 1) {
      s.phase = 'pk'
      s.stage = ballot.leaders
    }
    this.publish(ACTIONS[kind][0], describeBallot(ballot), { ballot })
    const { leaders } = ballot
    const line = !leaders.length ? '无人得票。' : leaders.length === 1 ? leaders[0] + '号领先。' : '票数相同。'
    const decisionNotes = this.groupNotes(kind, results, ballot.votes)
    await this.show(this.frame('reveal', this.title(kind) + ' · 揭票', line, { kind }, { decisionKind: kind, decisionNotes }))
    return leaders
  }

  async election() {
    const s = this.s
    const { answers: run, results: registrations } = await this.ask('run', s.alive)
    s.phase = 'campaign'
    const candidates = s.candidates = s.order.filter(id => run[id].action === '参选')
    const line = candidates.length ? numbers(candidates) + '参选。' : '无人参选。'
    this.publish('报名', line)
    await this.show(this.frame('run', this.prefix + ' · 警长竞选', line, { candidates },
      { decisionKind: 'run', decisionNotes: this.groupNotes('run', registrations) }))
    await this.speech('campaign', candidates)
    let noVoters = false
    if (candidates.length) {
      const { answers: stay, results } = await this.ask('stay', candidates)
      s.phase = 'elect'
      const stage = s.stage = candidates.filter(id => stay[id].action === '留选')
      const list = stage.length ? numbers(stage) + '留选。' : '全部退水。'
      this.publish('退水', list)
      await this.show(this.frame('stay', this.prefix + ' · 退水', list, { candidates, stage },
        { decisionKind: 'stay', decisionNotes: this.groupNotes('stay', results) }))
      noVoters = stage.length === s.alive.length
      const leaders = stage.length > 1 ? await this.vote('elect') : stage
      s.badge = leaders.length === 1 ? leaders[0] : 0
      s.ballots = []
    }
    s.phase = 'badge'
    const result = s.badge ? s.badge + '号当选。' : (noVoters ? '全员留选，无选民。' : '') + '本局无警徽。'
    this.publish('警长', result)
    await this.show(this.frame('badge', this.prefix + ' · 警徽', result, { target: s.badge }))
  }

  async transfer() {
    const s = this.s, id = s.badge
    if (!id || s.alive.includes(id)) return
    const { answers, results } = await this.ask('transfer', [id])
    s.badge = answers[id].target || 0
    const line = s.badge ? id + '号交徽给' + s.badge + '号。' : id + '号撕徽。'
    this.publish('警徽', line)
    await this.show(this.frame('transfer', this.prefix + ' · 警徽', line, { source: id, target: s.badge },
      this.addThought(id, 'transfer', results[id])))
  }

  async batch(deaths, morning, noVoters = false) {
    const s = this.s
    const gone = deaths.map(d => d.id)
    s.alive = s.alive.filter(id => !gone.includes(id))
    const phase = morning ? 'dawn' : 'exile'
    s.phase = phase
    s.batch = { phase, deaths, shotResolved: false }
    const title = morning ? '黎明' : '放逐'
    const line = gone.length ? numbers(gone) + (morning ? '出局。' : '被放逐。')
      : morning ? '平安夜。' : noVoters ? '全员上台，无选民。平安日。' : '平安日。'
    this.gunner = s.alive.length && deaths.find(d => s.roles[d.id] === '猎人' && ['刀死','放逐'].includes(d.cause))?.id
    this.publish(title, line, { gone })
    if (gone.length) {
      s.quiet = 0
      if (!morning) this.recap.push(this.prefix + ' · ' + line)
      await this.show(this.frame(phase, this.prefix + ' · ' + title, line, { gone }))
      if (hasLastWords(phase, s.day)) {
        const start = this.deal.last.find(id => gone.includes(id))
        await this.speech('last', around(gone, start, s.direction, this.config.n))
      }
    }
    if (this.gunner) {
      const id = this.gunner
      const { answers, results } = await this.ask('shot', [id])
      this.gunner = undefined
      const target = answers[id].target
      const observer = this.addThought(id, 'shot', results[id])
      if (target) {
        s.alive = s.alive.filter(x => x !== target)
        s.quiet = 0
        const text = id + '号开枪，' + target + '号出局。'
        const extra = { shot: [id, target], gone: [target] }
        this.publish('猎人', text, extra)
        this.recap.push(this.prefix + ' · ' + text)
        await this.show(this.frame('shot', this.prefix + ' · 猎人', text, extra, observer))
      }
    }
    if (!morning) s.quiet = s.alive.length === s.start ? s.quiet + 1 : 0
    if (!gone.length) await this.show(this.frame(phase, this.prefix + ' · ' + title, line, { gone }))
    const result = verdict(s.roles, s.alive, this.goal, morning ? 0 : s.quiet, { poison: s.poison, recap: this.recap })
    if (!result) {
      await this.transfer()
      return false
    }
    if (result === '和局' && s.quiet === 2) this.recap.push('连续两整轮无减员。')
    s.phase = 'end'
    this.publish('终局', result)
    const finale = { order: ids(this.config.n), goal: this.goal, nights: this.finaleNights }
    // 只在翻牌后发布按席、按行动排列的执行通道，避免暗投和夜间泄题。
    const executions = {}
    for (const { id, day, kind, executions: calls } of s.decisions) {
      if (calls) (executions[id] ??= []).push(...calls.map(call => ({ day, kind, ...executionOf(call) })))
    }
    if (Object.keys(executions).length) finale.executions = executions
    const end = this.frame('end', '终局 · ' + this.goal, result + '。',
      { result, roles: s.roles, recap: this.recap, finale })
    finale.ratings = rateMatch(end)
    await this.show(end)
    return true
  }

  async plot(record, live) {
    const { pack, plots } = record
    const round = plots.length + 1
    this.s.round = round
    const title = pack.length === 1 ? '孤狼密谋' : round === 3 ? '密谋加时' : '密谋之' + (round === 1 ? '一' : '二')
    const choices = {}, rawDialogue = [], emotions = {}, dialogue = [], lines = []
    const briefIndex = this.packBrief.length
    plots.push(choices)
    // 前一席定案后才构造下一席的上下文。语气标签只随原声送入合成器。
    for (const id of pack) {
      const { results } = await this.ask('plot', [id])
      const { choice, voice_emotion } = results[id]
      const text = stripVoiceTags(label(choice))
      choices[id] = choice.action === '发言' ? { action: '发言', text } : choice
      rawDialogue.push({ id, text: label(choice) })
      emotions[id] = voice_emotion
      dialogue.push({ id, text })
      lines.push(id + '号 · ' + text)
      this.packBrief[briefIndex] = title + ' · ' + lines.join('　')
    }
    live.plots.push({ round, entries: dialogue })
    for (const id of pack) this.remember(id, this.packBrief[briefIndex])
    await this.show(this.nightFrame({ fx: 'plot', pack, pair: pack, dialogue, speaker: pack[0],
      title: this.prefix + ' · ' + title, line: pack.length > 1 ? '狼队密谋。' : '孤狼密谋。',
      quote: dialogue[0].text, detail: lines.slice(1).join('　') }), { emotions, rawDialogue })
  }

  async wolves(live) {
    const s = this.s, pack = s.queue
    const record = { day: s.day, pack, plots: [] }
    s.nights.push(record)
    for (let i = 0; i < plotRounds(pack); i++) await this.plot(record, live)

    const { answers, results } = await this.ask('knife', pack)
    const { leaders } = tally('knife', pack, answers)
    let revote
    if (pack.length >= 2 && leaders.length > 1) {
      record.firstKnives = answers
      live.knifeFirstVotes = knifeVotes(pack, answers)
      const split = '初票分歧 · ' + describeKnives(live.knifeFirstVotes) + '。并列最高 ' + numbers(leaders)
      this.packBrief.push(split)
      for (const id of pack) this.remember(id, split)
      await this.plot(record, live)
      revote = await this.ask('knife', pack)
      record.knives = revote.answers
    } else record.knives = answers

    const decision = knifeResult(pack, record.knives)
    s.queue = decision.queue
    s.knife = decision.target
    const source = decision.judge || pack[0]
    live.knife = s.knife || 0
    live.knifeSource = source
    live.knifeVotes = knifeVotes(pack, record.knives)
    if (decision.judge) live.knifeDecider = decision.judge
    const line = s.knife ? '刀落' + s.knife + '号。' : '空刀。'
    const detail = (record.firstKnives ? '加时重投 · ' : '') + describeKnives(live.knifeVotes) +
      (decision.judge ? '。仍平票，队序' + decision.judge + '号裁决' : '') + '。裁决顺序 ' + numbers(s.queue)
    this.packBrief.unshift(line + detail)
    for (const id of pack) this.remember(id, line + detail)
    if (pack.includes(this.hub.human)) this.hub.refreshNight(this.nightFrame())
    // 初票分歧只交明票型，等加时落刀后才一起揭示两轮依据。
    const decisionNotes = this.groupNotes('knife', results, live.knifeFirstVotes || live.knifeVotes, { round: 1 })
    if (revote) decisionNotes.push(...this.groupNotes('knife', revote.results, live.knifeVotes, { round: 2 }))
    if (decisionNotes.length) live.reasons = { knife: decisionNotes }
    await this.show(this.nightFrame({ fx: 'knife', source, ...(s.knife && { target: s.knife }), pack: s.queue,
      title: this.prefix + ' · 狼队', line, detail, quote: '刀票已定。', speaker: source, decisionKind: 'knife', decisionNotes }))
    return [line]
  }

  async playNight() {
    const s = this.s
    this.lastGuard = s.guard
    this.packBrief = []
    this.knifeNotice = undefined
    this.night = true
    s.phase = 'night'
    s.order = []
    s.ballots = []
    s.stage = []
    s.start = s.alive.length
    s.queue = s.queue.filter(id => s.alive.includes(id))
    const live = { day: s.day, pending: true, plots: [] }
    this.liveNights.push(live)
    this.publish('暗幕', '入夜。')
    await this.show(this.nightFrame())
    const log = await this.wolves(live)
    // 当夜实守从空开始。s.guard 只负责下一次选项禁连守。
    const night = { day: s.day }
    if (s.knife) night.knife = s.knife
    const active = role => s.alive.find(id => s.roles[id] === role)
    for (const [role, kind] of [[GODS[3], 'guard'], [GODS[0], 'check'], [GODS[1], 'medicine']]) {
      const id = active(role)
      if (!id || kind === 'medicine' && !s.heal && !s.poison) continue
      if (kind === 'medicine' && s.heal) {
        this.knifeNotice = s.knife ? '本夜刀口：' + s.knife + '号' : '本夜空刀'
        this.remember(id, this.knifeNotice)
        s.notices.push({ id, day: s.day, text: this.knifeNotice })
      }
      const { answers, results } = await this.ask(kind, [id])
      const { target, action } = answers[id]
      let line = label(answers[id])
      const details = { title: this.prefix + ' · ' + role, speaker: id, source: id, fx: 'pass' }
      if (kind === 'guard') live.guard = target || 0
      if (target) {
        details.target = target
        if (kind === 'guard') {
          night.guard = target
          details.fx = 'guard'
        } else if (kind === 'check') {
          night.check = s.checks.at(-1)
          live.check = { actor: id, target, result: night.check.result }
          details.fx = 'inspect'
          details.inspectResult = night.check.result
          line += '，' + (night.check.result === '查杀' ? '狼人' : '好人')
        } else if (action === '救') {
          night.save = target
          details.fx = 'save'
          live.save = target
        } else {
          night.poison = target
          live.poison = target
          details.fx = 'poison'
        }
      }
      const reason = this.addThought(id, kind, results[id])
      if (reason.quote) {
        live.reasons ??= {}
        live.reasons[kind] = { id, ...reason, ...(target && { target }) }
      }
      log.push(id + '号' + line)
      await this.show(this.nightFrame({ ...details, ...reason, line: line + '。' }))
    }
    night.deaths = dawn(s.alive, night)
    live.deaths = night.deaths
    live.pending = false
    this.finaleNights.push(night)
    this.recap.push(this.prefix + ' · ' + log.join('　') + '　' +
      (night.deaths.map(d => d.id + '号' + d.cause).join('，') || '平安夜'))
    this.night = false
    return this.batch(night.deaths, true)
  }

  async play() {
    const s = this.s, { n, sheriff, focus } = this.config
    // 开局只读一次。中途补跑旧局或清空经验都不会改变本局各席得到的材料。
    if (this.useMemory) {
      try {
        const data = this.modelMemory.listAllMemory()
        this.experience = Object.fromEntries(this.config.seats.map(({ model }) =>
          [model, experienceFor(data[model])]))
      } catch { this.memoryError = '经验库读取失败，本局不引用过往经验' }
    }
    if (this.preview) await this.show(this.frame('ready', n + ' 席 · ' + this.goal, '全员落座。'))
    let first
    for (s.day = 1; s.day <= 2 * n - 2; s.day++) {
      if (await this.playNight()) return
      first = first ? around(s.alive, first % n + 1, 1, n)[0] : this.deal.first.find(id => s.alive.includes(id))
      s.order = around(s.alive, first, s.direction, n)
      this.publish('轮序', (s.direction === 1 ? '顺行' : '逆行') + ' · ' + numbers(s.order))
      if (s.day === 1 && sheriff) await this.election()
      await this.speech('speak', s.order)
      if (focus && s.alive.length >= 4) {
        const { answers } = await this.ask('invite', s.alive)
        const pair = mutual(s.alive, answers)
        if (pair.length) {
          s.pair = s.order.filter(id => pair.includes(id))
          await this.speech('focus', s.pair)
        }
      }
      let leaders = await this.vote('vote')
      const noVoters = leaders.length === s.alive.length
      if (leaders.length > 1) {
        s.stage = leaders
        await this.speech('pk', s.order.filter(id => leaders.includes(id)))
        leaders = await this.vote('revote')
      }
      if (await this.batch(leaders.length === 1 ? [{ id: leaders[0], cause: '放逐' }] : [], false, noVoters)) return
      s.direction *= -1
    }
    throw new Error('已超过规则允许的最大轮数')
  }

  saveMemory(frame) {
    if (!this.useMemory || !frame.postgame?.length) return
    try { rememberPostgame(this.modelMemory, frame, frame.postgame) }
    catch { this.memoryError = '赛后经验写入失败' }
  }

  run() {
    return this.done ??= this.play().then(async () => {
      const frame = this.hub.channels.public.latest
      if (frame?.phase !== 'end') throw new Error('对局未进入终局')
      // 原终局已经送达。赛后任务不再改变判决，也不等待导演放行。
      try { await this.archiveDecisions?.(this.s.decisions) }
      catch { this.archiveError = '本局个人决定归档失败' }
      if (this.postgame && !this.stopped) {
        try {
          const entries = await collectPostgame(frame, this.s.decisions, this)
          if (entries.length) {
            this.hub.publishPostgame(entries)
            if (!this.deferMemory) this.saveMemory(this.hub.channels.public.latest)
          }
        } catch {
          if (!this.stopped) this.archiveError = '赛后复盘未完成'
        }
      }
      return this.hub.channels.public.latest
    }).catch(error => {
      if (!this.stopped && error !== stopped) throw error
    }).finally(() => this.cleanupSessions())
  }
}
