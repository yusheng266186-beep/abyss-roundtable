import { ACTIONS, choices, hasLastWords, ids, isSpeech, knifeResult, label, project,
  tally, validate } from '../web/js/protocol.js'

const nightRoles = { plot: '狼人', knife: '狼人', guard: '守卫', check: '预言家', medicine: '女巫' }
const polls = ['elect', 'vote', 'revote']

// history 是与前端同源的已公告流水。按当时的票重恢复警长，绝不用今天的徽主重算旧票。
function publicRecord(history, day) {
  const ballots = [], first = new Map()
  const entries = history.map(entry => {
    const { day: date, title, speaker, line, gone, shot, ballot } = entry
    const item = { day: date, title, line }
    if (speaker) {
      item.speaker = speaker
      if (date < day) {
        const sentences = line.match(/[^。！？；]*[。！？；]+|[^。！？；]+$/g) || []
        const kept = sentences.filter((s, i) => i === 0 || i === sentences.length - 1 ||
          /[0-9零一二三四五六七八九十]|跳|认|狼|民|神|猎|巫|守|验|预言|金水|查杀|投|票|站边|警徽/.test(s))
        if (kept.length < sentences.length) {
          item.line = kept.join('…')
          item.excerpt = true
        }
      }
    }
    if (gone) item.gone = [...gone]
    if (shot) item.shot = [...shot]
    if (ballot && polls.includes(ballot.kind) && ballot.votes.length) {
      const { kind, votes, excluded } = ballot
      const answers = Object.fromEntries(votes.map(({ id, target }) => [id, { target }]))
      const voters = votes.map(v => v.id)
      const badge = votes.find(v => v.weight === 1.5)?.id
      const result = tally(kind, [...voters, ...excluded], answers, badge)
      if (kind === 'vote') first.set(date, answers)
      if (kind === 'revote') result.changes = result.votes.filter(v => first.get(date)[v.id].target !== v.target)
      ballots.push({ day: date, ...result })
    }
    return item
  })
  return { history: entries, ballots }
}

function publicView(s, kind) {
  const { config, day, alive, order = [], direction, badge = 0, quiet = 0, history = [] } = project(s)
  const { n, wolves, gods, villagers, self, sheriff, focus } = config
  const { errors, goal } = validate(config)
  if (errors.length) throw new Error(errors.join('，'))
  const phase = Object.hasOwn(nightRoles, kind) ? 'night' : kind
  const view = {
    config: { n, wolves, gods: [...gods], villagers, goal, self, sheriff, focus }, day, phase,
    order: [...order], badge, quiet,
    seats: ids(n).map(id => ({ id, alive: alive.includes(id) })),
    ...publicRecord(history, day)
  }
  if (order.length) view.direction = direction
  if (['campaign', 'stay'].includes(kind)) view.candidates = [...s.candidates]
  if (['elect', 'pk', 'revote'].includes(kind)) view.stage = [...s.stage]
  if (kind === 'focus') view.pair = [...s.pair]
  return view
}

// nights[].pack 为入夜队序。plots 每轮按座号索引已定选择，knives 同理。
// 必须全员齐备且本人在当夜队列里，才将该组按队序抄给本人。
function packHistory(s, id) {
  const records = []
  for (const { day, pack, plots = [], knives } of s.nights || []) {
    if (!pack?.includes(id) || day > s.day) continue
    const record = { day, plots: [] }
    for (const round of plots.slice(0, 2)) {
      if (!pack.every(wolf => round[wolf])) break
      record.plots.push(pack.map(id => ({ id, text: label(round[id]) })))
    }
    if (record.plots.length === 2 && knives && pack.every(wolf => knives[wolf])) {
      record.votes = pack.map(id => ({ id, target: knives[id].target || 0 }))
      record.knife = knifeResult(pack, knives).target || '空刀'
    }
    if (record.plots.length) records.push(record)
  }
  return records
}

function gunRight(s, id) {
  const death = s.batch?.deaths.find(d => d.id === id)
  return s.roles[id] === '猎人' && !s.alive.includes(id) && s.alive.length > 0 &&
    !s.batch?.shotResolved && ['刀死', '放逐'].includes(death?.cause)
}

// 只投影本席已定选择及自愿私记，决不转发原始模型输出或导演对象。
function personalView(s, id, kind) {
  const role = s.roles[id]
  const me = {
    id, role, alive: s.alive.includes(id), badge: s.badge === id,
    decisions: (s.decisions || []).filter(d => d.id === id).map(({ day, kind, choice }) =>
      ({ day, kind, choice: label(choice) })),
    private_monologue: (s.private_monologue?.[id] || []).map(({ day, kind, text }) => ({ day, kind, text }))
  }
  if (role === '狼人') {
    me.teammates = ids(s.config.n).filter(i => i !== id && s.roles[i] === role)
      .map(id => ({ id, alive: s.alive.includes(id) }))
    if (me.alive) me.queue = s.queue.filter(i => s.alive.includes(i))
    me.nights = packHistory(s, id)
  } else if (role === '预言家') {
    me.checks = (s.checks || []).filter(c => c.id === id && c.target)
      .map(({ day, target, result }) => ({ day, target, result: ['查杀', '狼人'].includes(result) ? '狼人' : '好人' }))
  } else if (role === '女巫') {
    me.potions = { heal: s.heal, poison: s.poison }
    if (s.notices) me.notices = s.notices.filter(n => n.id === id && (n.day < s.day || n.day === s.day && kind !== 'medicine'))
      .map(({ day, text }) => ({ day, text }))
    if (kind === 'medicine' && me.alive && s.heal) me.knife = s.knife || '空刀'
  } else if (role === '守卫') {
    me.previousGuard = s.guard || null
  } else if (gunRight(s, id)) {
    me.canShoot = true
  }
  return me
}

// choices 规定目标范围，调用前先核对行动人资格。批次和轮序由裁判传入。
function eligible(s, id, kind) {
  if (s.phase === 'end') return false
  if (kind === 'shot') return gunRight(s, id)
  if (kind === 'last') return !s.alive.includes(id) && hasLastWords(s.batch?.phase, s.day) &&
    s.batch.deaths.some(d => d.id === id)
  if (kind === 'transfer') return s.config.sheriff && s.badge === id && !s.alive.includes(id) && s.alive.length
  if (!s.alive.includes(id)) return false
  if (nightRoles[kind]) return s.roles[id] === nightRoles[kind] && (kind !== 'medicine' || s.heal || s.poison)
  if (['run', 'campaign', 'stay', 'elect'].includes(kind)) {
    if (!s.config.sheriff || s.day !== 1) return false
    if (kind === 'elect') return s.stage.length > 1 && !s.stage.includes(id)
    return kind === 'run' || s.candidates.includes(id)
  }
  if (kind === 'pk') return s.stage.includes(id)
  if (kind === 'revote') return !s.stage.includes(id)
  if (kind === 'invite') return s.config.focus && s.alive.length >= 4
  if (kind === 'focus') return s.config.focus && s.pair.includes(id)
  return kind === 'speak' || kind === 'vote'
}

// state 沿用协议的 s，另由裁判提供 roles、已公告 history、已结清 nights 和本批 batch。
// decisions 是 {id,day,kind,choice} 流水，private_monologue[座号] 只存 {day,kind,text}。
export function buildSeatContext(state, seatId, turn) {
  const { kind } = turn
  if (!Object.hasOwn(ACTIONS, kind) || !ids(state.config.n).includes(seatId) || !state.roles[seatId]) {
    throw new Error('未知席位或环节')
  }
  if (turn.seat !== undefined && turn.seat !== seatId) throw new Error('回合与席位不符')
  const options = eligible(state, seatId, kind) ? choices(kind, seatId, state) : []
  const action = {
    id: turn.id, seat: seatId, kind, label: ACTIONS[kind][0],
    audience: ['plot', 'knife'].includes(kind) ? '仅狼队' : isSpeech(kind) ? '全场' : '仅裁判',
    choices: options
  }
  if (turn.attempts) action.attempts = turn.attempts
  if (kind === 'plot') action.round = state.round
  if (kind === 'guard' && options.length && state.guard) action.reason = '上夜已守 ' + state.guard + ' 号，本夜不可连守。'
  return { public: publicView(state, kind), private: personalView(state, seatId, kind), turn: action }
}
