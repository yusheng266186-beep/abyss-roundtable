import { createHash, randomInt, randomUUID } from 'node:crypto'
import { ACTIONS, COATS_BY_GENDER, GODS, JUDGE_VOICE, normalizeConfig, VOICES_BY_GENDER, around, dawn,
  describeBallot, describeKnives, hasLastWords, ids, knifeResult, knifeVotes, label, mutual, numbers, plotRounds, project,
  stripVoiceTags, tally, totals, validate, verdict } from '../web/js/protocol.js'
import { rateMatch } from '../web/js/scoring.js'
import { invoke, runBatch } from './cli/router.js'
import { buildSeatContext, buildSeatTurn } from './memory-barrier.js'
import { decide } from './quality-gate.js'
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
  '强压抢权：习惯主动争夺警徽与话语主导权，用果断立场和直觉判断向对手持续施压，绝不把局势拱手让人。',
  '反常潜行：专挑对手习以为常的盲区下手，不按牌桌公认的常规顺序和默认套路出牌，出其不意打乱各方预判。'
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
  const deck = shuffle([...Array(wolves).fill('狼人'), ...gods, ...Array(villagers).fill('平民')])
  const roles = Object.fromEntries(ids(n).map(id => [id, deck[id - 1]]))
  const deal = { roles, queue: shuffle(ids(n).filter(id => roles[id] === '狼人')),
    direction: draw(2) ? 1 : -1, first: shuffle(ids(n)), last: shuffle(ids(n)), seating: shuffle(ids(n)) }
  // 追加独立抽签，保留已有种子对应的身份、轮序和模型排座。
  const males = Math.floor(n / 2) + (n % 2 ? draw(2) : 0)
  return { ...deal, genders: shuffle([...Array(males).fill('male'), ...Array(n - males).fill('female')]),
    maleVoices: shuffle([...VOICES_BY_GENDER.male]), femaleVoices: shuffle([...VOICES_BY_GENDER.female]),
    maleCoats: coats(COATS_BY_GENDER.male, males), femaleCoats: coats(COATS_BY_GENDER.female, n - males),
    humanSeat: draw(n) + 1,
    // 末尾追加本局隐秘博弈倾向，保证既有种子的底牌、排座、声线与背影抽签序列不变。
    instincts: Object.fromEntries(ids(n).map(id => [id, INSTINCTS[draw(INSTINCTS.length)]])) }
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
  if (phase === 'night' && o.fx) {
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

const stopped = Symbol('已停局')
const polls = ['elect', 'vote', 'revote']

export class GameEngine {
  constructor(options = {}) {
    const { human: requested = 0, seed, preview = false, voice = true, game = randomUUID() } = options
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
    this.voice = voice
    this.postgame = options.postgame ?? options.config?.postgame ?? true
    this.useMemory = options.useMemory ?? options.memory ?? options.config?.memory ?? true
    if (typeof this.postgame !== 'boolean' || typeof this.useMemory !== 'boolean') throw new RangeError('复盘和记忆开关须为布尔值')
    this.modelMemory = options.modelMemory || createModelMemory(options)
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
  }
  checkActive() {
    if (this.stopped) throw stopped
  }

  call(id, request) {
    this.checkActive()
    const signal = request.polish && request.timeoutMs > 0
      ? AbortSignal.any([this.signal, AbortSignal.timeout(request.timeoutMs)]) : this.signal
    return this.invoke(id, { ...request, seatRoute: this.config.seats[id - 1].model, signal })
  }

  // 在单次请求处挂起，保留本席原提示、纠错次数和已经锁定的同组答卷。
  async requestAI(id, request) {
    while (!this.stopped) {
      try {
        const reply = await this.call(id, request)
        if (reply?.data !== undefined) return reply
        throw new Error('模型尚未交卷')
      } catch (error) {
        this.checkActive()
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

  record(id, kind, choice, note) {
    const s = this.s
    const cleanChoice = choice.action === '发言' ? { ...choice, text: stripVoiceTags(choice.text) || choice.text.trim() } : choice
    const cleanNote = stripVoiceTags(note)
    s.decisions.push({ id, day: s.day, kind, choice: cleanChoice })
    this.remember(id, ACTIONS[kind][0] + ' · ' + label(cleanChoice))
    if (cleanNote) {
      const notes = s.private_monologue[id] ??= []
      notes.push({ day: s.day, kind, text: cleanNote })
      this.remember(id, '私记 · ' + cleanNote)
    }
    // 单席能力锁定即生效，私屏撤去回合时同时交付本席最新权益和查验。
    if (kind === 'guard') s.guard = choice.target
    if (kind === 'check' && choice.target) {
      const wolf = s.roles[choice.target] === '狼人'
      s.checks.push({ id, day: s.day, target: choice.target, result: wolf ? '查杀' : '金水' })
      this.remember(id, label(choice) + '，' + (wolf ? '狼人' : '好人'))
    }
    if (choice.action === '救') s.heal = false
    if (choice.action === '毒') s.poison = false
    if (kind === 'shot') s.batch.shotResolved = true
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
    const frame = { v: 2, version: 2, game: this.game, config, day, phase, alive, badge, order, direction,
      title, line, quiet, human: this.hub.human, ballots: [...ballots], history: [...history], ...extra }
    const observer = { identities: roles, thoughts: [...this.thoughts], potions: this.potions, ...details }
    const view = project({ ...frame, human: 0, observer }, true)
    observer.role = view.reflectionRole
    // 导演快照与终局公开翻牌分开，后续定案不能改写已经发出的幕。
    if (!frame.human) observer.nights = structuredClone(this.liveNights)
    const { fx } = project(frame)
    if (fx) frame.fx = fx
    return { ...frame, observer }
  }

  async voiceFrame(frame, hidden, options) {
    const target = hidden ? frame.observer : frame
    const channel = hidden ? this.hub.channels.director : this.hub.channels.public
    const speaker = !hidden && frame.speaker || 0
    const file = (hidden ? 'd-' : '') + (channel.seq + 1) + '-' + speaker + '.wav'
    const pass = line => line === '过' ? '过。' : line
    const seat = (id, text, emotion = '中性') => ({ text: pass(text), voice: this.config.seats[id - 1].voice, emotion })
    const dialogue = options.rawDialogue || target.dialogue
    const content = dialogue ? { segments: dialogue.map(({ id, text }) => seat(id, text, options.emotions[id])) }
      : speaker ? seat(speaker, options.rawText || frame.line, options.emotion) : { text: narration(frame), voice: JUDGE_VOICE, emotion: '中性' }
    return recordAudio(target, content, this.game, file, this)
  }

  async show(frame, options = {}) {
    this.checkActive()
    const hidden = frame.phase === 'night' && !!frame.observer.fx
    if (hidden) await this.hub.waitForDirector()
    this.checkActive()
    const duration = this.voice && frame.fx ? await this.voiceFrame(frame, hidden, options) : undefined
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
      pending = this.hub.request(turn, base, (choice, note) => this.record(human, kind, choice, note))
    }
    const tasks = ai.map(id => async () => {
      const index = this.records[id].length
      results[id] = await decide(contexts.get(id), (seat, request) => this.requestAI(seat, request), {
        polish: (seat, request) => this.call(seat, request),
        lock: ({ choice, monologue }) => {
          this.checkActive()
          this.record(id, kind, choice, monologue)
        }
      })
      // 润色只替换已锁定答卷的正文，接管记录与最终原话保持一致。
      if (results[id].choice.action === '发言') {
        const cleanText = stripVoiceTags(results[id].choice.text) || results[id].choice.text.trim()
        this.records[id][index] = '第 ' + s.day + ' 轮 · ' + ACTIONS[kind][0] + ' · ' + cleanText
      }
    })
    const [, input] = await Promise.all([runBatch(tasks, 4, this.signal), pending])
    this.checkActive()
    if (input) results[human] = input
    const answers = Object.fromEntries(actors.map(id => [id, results[id].choice]))
    return { answers, results }
  }

  async speech(kind, actors) {
    let preparing = false
    for (const [index, id] of actors.entries()) {
      const { results } = await this.ask(kind, [id], preparing)
      const { choice, monologue, tags, voice_emotion } = results[id]
      const rawText = choice.action === '发言' ? choice.text : null
      const line = rawText ? (stripVoiceTags(rawText) || label(choice)) : label(choice)
      const cleanMonologue = stripVoiceTags(monologue)
      const extra = { speaker: id, links: lightLinks(line, id, this.s.alive) }
      if (kind === 'focus') extra.pair = actors
      const observer = {}
      if (choice.action === '发言') {
        if (cleanMonologue) {
          this.thoughts.push({ id, day: this.s.day, kind, quote: cleanMonologue })
          observer.quote = cleanMonologue
        }
        if (tags?.length) observer.tags = tags
      }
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
    const { answers } = await this.ask(kind, voters)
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
    await this.show(this.frame('reveal', this.title(kind) + ' · 揭票', line, { kind }))
    return leaders
  }

  async election() {
    const s = this.s
    const { answers: run } = await this.ask('run', s.alive)
    s.phase = 'campaign'
    const candidates = s.candidates = s.order.filter(id => run[id].action === '参选')
    const line = candidates.length ? numbers(candidates) + '参选。' : '无人参选。'
    this.publish('报名', line)
    await this.show(this.frame('run', this.prefix + ' · 警长竞选', line, { candidates }))
    await this.speech('campaign', candidates)
    let noVoters = false
    if (candidates.length) {
      const { answers: stay } = await this.ask('stay', candidates)
      s.phase = 'elect'
      const stage = s.stage = candidates.filter(id => stay[id].action === '留选')
      const list = stage.length ? numbers(stage) + '留选。' : '全部退水。'
      this.publish('退水', list)
      await this.show(this.frame('stay', this.prefix + ' · 退水', list, { candidates, stage }))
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
    const { answers } = await this.ask('transfer', [id])
    s.badge = answers[id].target || 0
    const line = s.badge ? id + '号交徽给' + s.badge + '号。' : id + '号撕徽。'
    this.publish('警徽', line)
    await this.show(this.frame('transfer', this.prefix + ' · 警徽', line, { source: id, target: s.badge }))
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
      const { answers } = await this.ask('shot', [id])
      this.gunner = undefined
      const target = answers[id].target
      if (target) {
        s.alive = s.alive.filter(x => x !== target)
        s.quiet = 0
        const text = id + '号开枪，' + target + '号出局。'
        const extra = { shot: [id, target], gone: [target] }
        this.publish('猎人', text, extra)
        this.recap.push(this.prefix + ' · ' + text)
        await this.show(this.frame('shot', this.prefix + ' · 猎人', text, extra))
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

    const { answers } = await this.ask('knife', pack)
    const { leaders } = tally('knife', pack, answers)
    if (pack.length >= 2 && leaders.length > 1) {
      record.firstKnives = answers
      live.knifeFirstVotes = knifeVotes(pack, answers)
      const split = '初票分歧 · ' + describeKnives(live.knifeFirstVotes) + '。并列最高 ' + numbers(leaders)
      this.packBrief.push(split)
      for (const id of pack) this.remember(id, split)
      await this.plot(record, live)
      record.knives = (await this.ask('knife', pack)).answers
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
    await this.show(this.nightFrame({ fx: 'knife', source, ...(s.knife && { target: s.knife }), pack: s.queue,
      title: this.prefix + ' · 狼队', line, detail, quote: '刀票已定。', speaker: source }))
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
      const { answers } = await this.ask(kind, [id])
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
          if (night.guard === target) Object.assign(details, { fx: 'clash', clash: true, guardian: active('守卫') })
          live.save = target
          live.clash = !!details.clash
        } else {
          night.poison = target
          live.poison = target
          details.fx = 'poison'
        }
      }
      log.push(id + '号' + line)
      await this.show(this.nightFrame({ ...details, line: line + '。' }))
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
            if (this.useMemory) {
              try { rememberPostgame(this.modelMemory, frame, entries) }
              catch { this.memoryError = '赛后经验写入失败' }
            }
          }
        } catch {
          if (!this.stopped) this.archiveError = '赛后复盘未完成'
        }
      }
      return this.hub.channels.public.latest
    }).catch(error => {
      if (!this.stopped && error !== stopped) throw error
    })
  }
}
