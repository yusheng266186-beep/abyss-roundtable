import { createHash, randomInt, randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { ACTIONS, GODS, SELF, around, choices, dawn, describeBallot, hasLastWords, ids, isSpeech,
  knifeResult, label, mutual, numbers, preset, project, tally, totals, validate, verdict } from '../web/js/protocol.js'
import { invoke, runBatch } from './cli/router.js'
import { buildSeatContext } from './memory-barrier.js'
import { decide } from './quality-gate.js'
import * as ttsClient from './tts-client.js'
import { DirectorPace } from './director-pace.js'
import { SessionHub } from './session-hub.js'
import { resolveAudioPath } from './recorder.js'

export function normalizeConfig(input = {}) {
  const { n = 7 } = input
  if (!Number.isInteger(n) || n < 5 || n > 12) throw new RangeError('人数应为 5 至 12')
  const defaults = preset(n)
  const { wolves = defaults.wolves, gods = defaults.gods, villagers = n - wolves - gods?.length,
    self = SELF[1], sheriff = false, focus = false, judgeVoice = defaults.judgeVoice, seats = [] } = input
  if (!Array.isArray(gods) || !Array.isArray(seats) || seats.length > n ||
      typeof sheriff !== 'boolean' || typeof focus !== 'boolean' || typeof judgeVoice !== 'string') {
    throw new RangeError('板子格式无效')
  }
  const assigned = new Map()
  for (const [i, item] of seats.entries()) {
    const id = item?.id ?? i + 1
    if (!ids(n).includes(id) || assigned.has(id) || !item || typeof item !== 'object') throw new RangeError('席位无效')
    assigned.set(id, item)
  }
  const config = { n, wolves, gods: [...gods], villagers, self, sheriff, focus, judgeVoice,
    seats: defaults.seats.map(seat => {
      const { id } = seat
      const { model = seat.model, voice = seat.voice } = assigned.get(id) || {}
      if (typeof model !== 'string' || typeof voice !== 'string') throw new RangeError('模型或声线无效')
      return { id, model, voice }
    }) }
  const { errors } = validate(config)
  if (errors.length) throw new RangeError(errors.join('，'))
  return config
}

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
  const { n, wolves, gods, villagers } = config
  const deck = shuffle([...Array(wolves).fill('狼人'), ...gods, ...Array(villagers).fill('平民')])
  const roles = Object.fromEntries(ids(n).map(id => [id, deck[id - 1]]))
  return { roles, queue: shuffle(ids(n).filter(id => roles[id] === '狼人')),
    direction: draw(2) ? 1 : -1, first: shuffle(ids(n)), last: shuffle(ids(n)) }
}

function lightLinks(line, from, alive) {
  const links = []
  for (const hit of line.matchAll(/(保|相信|金水|怀疑|质疑|踩|查杀|问|对|不信|归票)\s*(\d{1,2})\s*号|(\d{1,2})\s*号\s*(金水|查杀)/g)) {
    const to = Number(hit[2] || hit[3])
    if (to !== from && alive.includes(to)) links.push({ from, to,
      tone: ['保','相信','金水'].includes(hit[1] || hit[4]) ? 'gold' : 'red' })
  }
  return links
}

const stopped = Symbol('已停局')
const polls = ['elect', 'vote', 'revote']

export class GameEngine {
  constructor(options = {}) {
    const { human = 0, seed, preview = false, voice = true, game = randomUUID() } = options
    const config = normalizeConfig(options.config)
    if (!Number.isInteger(human) || human < 0 || human > config.n) throw new RangeError('真人席号无效')
    this.config = config
    this.goal = validate(config).goal
    this.game = game
    this.preview = preview
    this.voice = voice
    this.invoke = options.invoke || invoke
    this.tts = options.ttsClient || ttsClient
    this.audioPath = options.audioPath || resolveAudioPath
    this.deal = dealCards(config, seed)
    const { roles, direction, queue } = this.deal
    const bottles = config.gods.includes('女巫')
    this.s = { config, roles, direction, queue, day: 1, alive: ids(config.n), badge: 0, order: [],
      heal: bottles, poison: bottles, stage: [], quiet: 0, history: [], ballots: [], checks: [],
      decisions: [], private_monologue: {}, nights: [], notices: [], batch: null }
    this.records = Array.from({ length: config.n + 1 }, () => [])
    this.thoughts = []
    this.finaleNights = []
    this.recap = []
    this.failures = new Map()
    this.pace = options.pace || new DirectorPace()
    this.hub = new SessionHub({ game, human, onFrame: options.onFrame,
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
    this.stopped = true
    this.pace.stop()
    this.hub.close()
    this.retry()
  }
  checkActive() {
    if (this.stopped) throw stopped
  }

  // 在单次请求处挂起，保留本席原提示、纠错次数和已经锁定的同组答卷。
  async requestAI(id, request) {
    while (!this.stopped) {
      try {
        const reply = await this.invoke(id, request)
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
    s.decisions.push({ id, day: s.day, kind, choice })
    this.remember(id, ACTIONS[kind][0] + ' · ' + label(choice))
    if (note?.trim()) {
      const notes = s.private_monologue[id] ??= []
      notes.push({ day: s.day, kind, text: note })
      this.remember(id, '私记 · ' + note)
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
      if (s.nights.at(-1)?.pack.includes(id)) brief.push(...this.packBrief)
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
      const kind = turn?.kind || frame.kind || frame.phase
      const excluded = ['elect','revote','pk','stay'].includes(kind) && s.stage.includes(id)
      brief = [rights, !alive || excluded ? '无投票权' : s.badge === id && kind !== 'elect' ? '放逐票 1.5 票' : '有投票权 · 1 票']
      if (role === '猎人') brief.push(this.gunner === id && !s.batch.shotResolved ? '本批可开枪' :
        alive ? '普通刀死或放逐后可开枪' : '无开枪权')
    }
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
    const { fx } = project(frame)
    if (fx) frame.fx = fx
    return { ...frame, observer }
  }

  async show(frame, duration) {
    this.checkActive()
    const hidden = frame.phase === 'night' && !!frame.observer.fx
    const silent = hidden && !this.hub.directorPeeked
    // 只在已透视的纯模型局预演夜行。未透视局停在可接手的公开边界。
    const preload = hidden && this.hub.directorPeeked
    await this.pace.show(frame, () => {
      this.boundary = !silent && !frame.thinking
      this.hub.publish(frame)
    }, { duration, silent, preload })
    this.boundary = false
    this.checkActive()
  }

  nightFrame(details) { return this.frame('night', this.prefix + ' · 暗幕', '天黑了。', {}, details) }
  title(kind) { return kind === 'pk' ? '平票对决' : this.prefix + ' · ' + ACTIONS[kind][0] }

  async ask(kind, actors) {
    this.checkActive()
    const s = this.s, human = this.hub.human
    const ai = actors.filter(id => id !== human)
    const voting = polls.includes(kind)
    // 枪权本身不公开。非票决的推演用无动效的中性幕，防止提前触发发言、报名或交徽。
    if (!this.night && kind !== 'shot' && (ai.length || voting)) {
      const extra = voting ? { kind, voters: actors } : {}
      if (ai.length) extra.thinking = { seats: actors, label: '深度推演中' }
      const frame = this.frame(voting ? 'waiting' : 'ready', this.title(kind), voting ? '同时暗投。' : '等待定案。', extra)
      if (!ai.length) this.hub.publish(frame)
      else await this.show(frame)
    }
    const contexts = new Map(ai.map(id => [id, buildSeatContext(s, id, { id: randomUUID(), kind })]))
    const results = {}
    let pending
    if (actors.includes(human)) {
      const audience = ['plot', 'knife'].includes(kind) ? '仅狼队' : isSpeech(kind) ? '全场' : '仅裁判'
      const turn = { id: randomUUID(), kind, label: ACTIONS[kind][0], audience, choices: choices(kind, human, s) }
      if (kind === 'guard' && s.guard) turn.reason = '上夜已守 ' + s.guard + ' 号，本夜不可连守。'
      const base = this.night ? this.nightFrame() : this.frame('turn', this.title(kind), '请' + human + '号定案。')
      pending = this.hub.request(turn, base, (choice, note) => this.record(human, kind, choice, note))
    }
    const tasks = ai.map(id => async () => {
      const result = await decide(contexts.get(id), (seat, request) => this.requestAI(seat, request))
      this.checkActive()
      results[id] = result
      this.record(id, kind, result.choice, result.monologue)
    })
    const [, input] = await Promise.all([runBatch(tasks, 4), pending])
    this.checkActive()
    if (input) results[human] = input
    const answers = Object.fromEntries(actors.map(id => [id, results[id].choice]))
    return { answers, results }
  }

  async speech(kind, actors) {
    for (const id of actors) {
      const { results } = await this.ask(kind, [id])
      const { choice, monologue, tags, voice_emotion } = results[id]
      const line = label(choice)
      const extra = { speaker: id, links: lightLinks(line, id, this.s.alive) }
      if (kind === 'focus') extra.pair = actors
      const observer = {}
      let duration
      if (choice.action === '发言') {
        if (monologue) {
          this.thoughts.push({ id, day: this.s.day, kind, quote: monologue })
          observer.quote = monologue
        }
        if (tags?.length) observer.tags = tags
        if (this.voice) {
          const file = (this.hub.channels.public.seq + 1) + '-' + id + '.wav'
          try {
            const outputPath = this.audioPath(this.game, file)
            const audio = await this.tts.synthesize({ text: line, voice: this.config.seats[id - 1].voice,
              emotion: voice_emotion || '中性', outputPath })
            if (audio.ok && Number.isFinite(audio.duration) && audio.cues?.[0]?.[0] === 0 &&
                audio.cues.every(([t, text], i) => Number.isFinite(t) && t < audio.duration &&
                  (!i || t > audio.cues[i - 1][0]) && typeof text === 'string' && text.trim()) &&
                (await stat(outputPath)).size > 44) {
              duration = audio.duration
              extra.audio = '/voice/' + this.game + '/' + file
              extra.cues = audio.cues.map(([t, text]) => [t, text])
            }
          } catch { /* 语音服务或文件不可用时保留完整字幕 */ }
        }
      }
      this.publish(ACTIONS[kind][0], line, { speaker: id, links: extra.links })
      await this.show(this.frame(kind, this.title(kind), line, extra, observer), duration)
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
    this.publish(ACTIONS[kind][0], describeBallot(ballot), { ballot })
    const { leaders } = ballot
    const line = !leaders.length ? '无人得票。' : leaders.length === 1 ? leaders[0] + '号领先。' : '票数相同。'
    await this.show(this.frame('reveal', this.title(kind) + ' · 揭票', line, { kind }))
    return leaders
  }

  async election() {
    const s = this.s
    const { answers: run } = await this.ask('run', s.alive)
    const candidates = s.candidates = s.order.filter(id => run[id].action === '参选')
    const line = candidates.length ? numbers(candidates) + '参选。' : '无人参选。'
    this.publish('报名', line)
    await this.show(this.frame('run', this.prefix + ' · 警长竞选', line, { candidates }))
    await this.speech('campaign', candidates)
    let noVoters = false
    if (candidates.length) {
      const { answers: stay } = await this.ask('stay', candidates)
      const stage = s.stage = candidates.filter(id => stay[id].action === '留选')
      const list = stage.length ? numbers(stage) + '留选。' : '全部退水。'
      this.publish('退水', list)
      await this.show(this.frame('stay', this.prefix + ' · 退水', list, { candidates, stage }))
      noVoters = stage.length === s.alive.length
      const leaders = stage.length > 1 ? await this.vote('elect') : stage
      s.badge = leaders.length === 1 ? leaders[0] : 0
      s.ballots = []
    }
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
    s.batch = { phase, deaths, shotResolved: false }
    const title = morning ? '黎明' : '放逐'
    const line = gone.length ? numbers(gone) + (morning ? '出局。' : '被放逐。')
      : morning ? '平安夜。' : noVoters ? '全员上台，无选民。平安日。' : '平安日。'
    this.gunner = s.alive.length && deaths.find(d => s.roles[d.id] === '猎人' && ['刀死','放逐'].includes(d.cause))?.id
    this.publish(title, line, { gone })
    if (gone.length) {
      if (morning) s.quiet = 0
      else this.recap.push(this.prefix + ' · ' + line)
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
    const result = verdict(s.roles, s.alive, this.goal, morning ? 0 : s.quiet)
    if (!result) {
      await this.transfer()
      return false
    }
    if (s.quiet === 2) this.recap.push('连续两整轮无减员。')
    this.publish('终局', result)
    const finale = { order: ids(this.config.n), goal: this.goal, nights: this.finaleNights }
    await this.show(this.frame('end', '终局 · ' + this.goal, result + '。',
      { result, roles: s.roles, recap: this.recap, finale }))
    return true
  }

  async wolves() {
    const s = this.s, pack = s.queue
    const record = { day: s.day, pack, plots: [] }
    s.nights.push(record)
    for (s.round = 1; s.round <= 2; s.round++) {
      const { answers } = await this.ask('plot', pack)
      record.plots.push(answers)
      const dialogue = pack.map(id => ({ id, text: label(answers[id]) }))
      const lines = dialogue.map(({ id, text }) => id + '号 · ' + text)
      const summary = '密谋第' + s.round + '轮 · ' + lines.join('　')
      this.packBrief.push(summary)
      for (const id of pack) this.remember(id, summary)
      await this.show(this.nightFrame({ fx: 'plot', pack, pair: pack, dialogue, speaker: pack[0],
        title: this.prefix + ' · 密谋之' + (s.round === 1 ? '一' : '二'),
        line: pack.length > 1 ? '狼队密谋。' : '孤狼密谋。', quote: dialogue[0].text, detail: lines.slice(1).join('　') }))
    }
    const { answers } = await this.ask('knife', pack)
    record.knives = answers
    const decision = knifeResult(pack, answers)
    s.queue = decision.queue
    s.knife = decision.target
    const line = s.knife ? '刀落' + s.knife + '号。' : '空刀。'
    const detail = Object.entries(answers).map(([id, choice]) => id + '号' + label(choice)).join('，') +
      '。裁决顺序 ' + numbers(s.queue)
    this.packBrief.unshift(line + detail)
    for (const id of pack) this.remember(id, line + detail)
    const source = decision.judge || pack[0]
    await this.show(this.nightFrame({ fx: 'knife', source, ...(s.knife && { target: s.knife }), pack: s.queue,
      title: this.prefix + ' · 狼队', line, detail, quote: '刀票已定。', speaker: source }))
    return [line, detail]
  }

  async playNight() {
    const s = this.s
    this.lastGuard = s.guard
    this.packBrief = []
    this.knifeNotice = undefined
    this.night = true
    s.order = []
    s.ballots = []
    s.stage = []
    s.start = s.alive.length
    s.queue = s.queue.filter(id => s.alive.includes(id))
    this.publish('暗幕', '入夜。')
    await this.show(this.nightFrame())
    const log = await this.wolves()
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
      if (target) {
        details.target = target
        if (kind === 'guard') {
          night.guard = target
          details.fx = 'guard'
        } else if (kind === 'check') {
          night.check = s.checks.at(-1)
          details.fx = 'inspect'
          details.inspectResult = night.check.result
          line += '，' + (night.check.result === '查杀' ? '狼人' : '好人')
        } else if (action === '救') {
          night.save = target
          details.fx = 'save'
          if (night.guard === target) Object.assign(details, { fx: 'clash', clash: true, guardian: active('守卫') })
        } else {
          night.poison = target
          details.fx = 'poison'
        }
      }
      log.push(id + '号' + line)
      await this.show(this.nightFrame({ ...details, line: line + '。' }))
    }
    night.deaths = dawn(s.alive, night)
    this.finaleNights.push(night)
    this.recap.push(this.prefix + ' · ' + log.join('　') + '　' +
      (night.deaths.map(d => d.id + '号' + d.cause).join('，') || '平安夜'))
    this.night = false
    return this.batch(night.deaths, true)
  }

  async play() {
    const s = this.s, { n, sheriff, focus } = this.config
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
  }

  run() {
    return this.done ??= this.play().then(() => this.hub.channels.public.latest).catch(error => {
      if (error !== stopped) throw error
    })
  }
}
