import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once, EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { ids, match, preset, SELF, project } from '../../web/js/protocol.js'
import { GameEngine, dealCards, normalizeConfig } from '../game-engine.js'
import { DirectorPace, displayMs } from '../director-pace.js'
import { createApp, createServer } from '../index.js'
import { createReplayStore } from '../recorder.js'

// 直接执行契约中用到的 JSON Schema 关键字，契约有增补时测试会报出未识别的关键字。
const contract = await readFile(new URL('../../docs/frontend-backend-contract.md', import.meta.url), 'utf8')
const schema = JSON.parse(contract.split('```json')[1].split('```')[0])
const keywords = new Set(('$schema title $defs $ref type const enum anyOf allOf not if then else minimum maximum ' +
  'multipleOf minLength pattern minItems maxItems uniqueItems items prefixItems required properties propertyNames ' +
  'additionalProperties dependentRequired').split(' '))
const visited = new Set()
function conforms(v, rule = schema) {
  if (!visited.has(rule)) {
    for (const k of Object.keys(rule)) assert.ok(keywords.has(k), k)
    visited.add(rule)
  }
  if (rule.$ref && !conforms(v, rule.$ref.split('/').slice(1).reduce((obj, key) => obj[key], schema))) return false
  if ('const' in rule && rule.const !== v || rule.enum && !rule.enum.includes(v)) return false
  if (rule.anyOf && !rule.anyOf.some(r => conforms(v, r))) return false
  if (rule.allOf && !rule.allOf.every(r => conforms(v, r))) return false
  if (rule.not && conforms(v, rule.not)) return false
  if (rule.if) {
    const branch = conforms(v, rule.if) ? rule.then : rule.else
    if (branch && !conforms(v, branch)) return false
  }
  const type = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v
  if (rule.type && (rule.type === 'integer' ? !Number.isInteger(v) : type !== rule.type)) return false
  if (type === 'number' && (v < rule.minimum || v > rule.maximum || rule.multipleOf && v % rule.multipleOf)) return false
  if (type === 'string' && (v.length < rule.minLength || rule.pattern && !new RegExp(rule.pattern).test(v))) return false
  if (type === 'array') {
    if (v.length < rule.minItems || v.length > rule.maxItems || rule.uniqueItems && v.length !== new Set(v).size) return false
    return v.every((item, i) => {
      const sub = rule.prefixItems?.[i] ?? rule.items
      return !sub || conforms(item, sub)
    })
  }
  if (type === 'object') {
    if (rule.required?.some(k => !Object.hasOwn(v, k))) return false
    for (const [key, value] of Object.entries(v)) {
      if (rule.propertyNames && !conforms(key, rule.propertyNames)) return false
      if (rule.dependentRequired?.[key]?.some(k => !Object.hasOwn(v, k))) return false
      const sub = rule.properties?.[key] ?? rule.additionalProperties
      if (sub === false || sub && !conforms(value, sub)) return false
    }
  }
  return true
}

function checkFrames(frames, view, start = 1) {
  const nights = new Set()
  for (const f of frames) {
    assert.ok(conforms(f), view + ' 第' + f.seq + '帧 ' + f.phase)
    assert.equal(f.seq, start++)
    assert.equal('seat' in f, view === 'seat')
    assert.equal('observer' in f, view === 'director')
    if (view === 'director') assert.equal(f.human, 0)
    if (view === 'seat') assert.equal(f.human, f.seat.id)
    if (view === 'public' && f.phase === 'night') {
      assert.ok(!nights.has(f.day))
      nights.add(f.day)
      assert.equal(f.line, '天黑了。')
    }
    if (f.thinking) {
      assert.equal(f.thinking.label, '深度推演中')
      if (f.phase === 'waiting') assert.deepEqual(f.thinking.seats, f.voters)
    }
    assert.equal(f.config.seats.length, f.config.n)
    assert.equal(f.fx, project(f).fx)
    assert.ok(!('roles' in f) || f.phase === 'end')
  }
}

const selected = (action, target) => target ? { action, target } : { action }
const text = value => ({ action: '发言', text: value })
const choose = (turn, target) => turn.choices.find(c => c.target === target)
const quick = () => new DirectorPace({ mode: 'auto', measure: () => 0 })
function fake(script = () => {}) {
  return async (id, { userPrompt }) => {
    const [pub, me, turn] = userPrompt.split('\n\n').slice(0, 3).map(s => JSON.parse(s.slice(s.indexOf('\n') + 1)))
    const ctx = { pub, me, ...turn, day: pub.day, id, turn, feedback: userPrompt.split('\n\n')[3] }
    const answer = await script(ctx) || turn.choices[0]
    return { data: answer.choice ? answer : { choice: answer } }
  }
}
const seed = '盐湖'
function setup(config, customSeed = seed) {
  const deal = dealCards(normalizeConfig(config), customSeed)
  const seats = role => ids(config.n).filter(id => deal.roles[id] === role)
  return { deal, wolves: seats('狼人'), villagers: seats('平民'), guard: seats('守卫')[0],
    witch: seats('女巫')[0], hunter: seats('猎人')[0], seer: seats('预言家')[0] }
}
async function play(config, script, options = {}) {
  const director = [], pub = [], calls = []
  const game = new GameEngine({ config, seed, pace: quick(), voice: false,
    onFrame: (view, f) => (view === 'director' ? director : pub).push(f),
    invoke: fake(c => { calls.push(c); return script?.(c) }), ...options })
  const end = await game.run()
  assert.equal(end.phase, 'end')
  checkFrames(pub, 'public')
  checkFrames(director, 'director')
  assert.deepEqual(end.finale.order, ids(config.n))
  assert.equal(end.finale.nights.length, end.day)
  return { director, pub, calls, game, end, nights: end.finale.nights }
}
async function until(check) {
  for (let i = 0; i < 2000; i++) {
    const result = check()
    if (result) return result
    await wait(2)
  }
  assert.fail('测试未到达预期的断点')
}

test('自由组局补齐白名单字段，固定种子复现所有抽签，不复用游戏标识', () => {
  const config = normalizeConfig({ n: 5, seats: [{ id: 3, voice: '自选', key: '不可见' }], token: '不可见' })
  assert.deepEqual(config.seats[2], { ...preset(5).seats[2], voice: '自选' })
  assert.doesNotMatch(JSON.stringify(config), /不可见/)
  assert.deepEqual(dealCards(config, 0), dealCards(config, 0))
  assert.notDeepEqual(dealCards(config, 0), dealCards(config, 1))
  assert.notEqual(new GameEngine({ seed }).game, new GameEngine({ seed }).game)
  for (const invalid of [{ n: 4 }, { n: 13 }, { n: 7, wolves: 3 }, { gods: ['猎人','猎人'] },
    { n: 5, gods: ['预言家','女巫'] }, { self: '无' }, { sheriff: '开' }, { seats: [{ id: 0 }] }]) {
    assert.throws(() => normalizeConfig(invalid))
  }
  assert.throws(() => new GameEngine({ human: 8 }))
})

for (const n of [5, 7, 8, 9, 12]) {
  test(n + ' 席空轮完整双轨与协议纯核逐幕对照，晨间不按空轮判和', async () => {
    const config = { ...preset(n), sheriff: true, focus: true }
    const { end, game, pub, director } = await play(config, undefined, { preview: true })
    assert.equal(end.result, '和局')
    assert.equal(end.quiet, 2)
    assert.deepEqual(pub.filter(f => f.phase === 'dawn').map(f => f.quiet), [0, 1])
    assert.deepEqual(pub.filter(f => f.phase === 'exile').map(f => f.quiet), [1, 2])
    assert.equal(pub.filter(f => f.phase === 'night').length, 2)
    assert.equal(director.filter(f => f.observer.fx === 'plot').length, 4)
    assert.ok(pub.some(f => f.phase === 'run' && !f.candidates.length))
    assert.equal(pub.filter(f => f.phase === 'badge')[0].badge, 0)
    const frames = [...match(config, { preview: true, deal: { ...game.deal, game: game.game },
      decide: (kind, id, s, options) => options[0], annotate: () => ({}) })]
    const key = f => [f.day, f.phase, f.fx, f.line, f.speaker, f.alive, f.order, f.direction, f.quiet,
      f.ballots, f.badge, f.gone, f.observer.fx, f.observer.role]
    assert.deepEqual(director.filter(f => !f.thinking || f.phase === 'waiting').map(key), frames.map(key))
    assert.ok(!conforms({ ...end, observer: {}, seat: {} }))
    assert.ok(!conforms({ ...pub[1], thinking: { label: '深度推演中', seats: [1] } }))
    assert.ok(!conforms({ ...pub[0], config: { ...config, secret: 1 } }))
  })
}

test('屠城不按人数比例提前获胜，屠边按开局神民数固定，清狼优先', async () => {
  for (const n of [5, 8, 12]) {
    const { villagers, seer } = setup({ n })
    const targets = n === 5 ? [...villagers, seer] : villagers
    const { end } = await play({ n }, c => c.kind === 'knife' && choose(c, targets[c.day - 1]))
    assert.equal(end.result, '狼人胜')
    assert.equal(end.finale.goal, n === 5 ? '屠城' : '屠边')
    assert.equal(end.day, targets.length)
  }
  const { wolves } = setup({ n: 7 })
  const { end } = await play({ n: 7 }, c => c.kind === 'vote' && choose(c, wolves[c.day - 1]))
  assert.equal(end.result, '好人胜')
  assert.equal(end.day, 2)
})

test('狼队两轮各自齐交后共享，四狼平刀仅裁决者移至队尾，非狼不获密谋', async () => {
  const config = { n: 12 }
  const { deal, villagers } = setup(config)
  const pack = deal.queue
  const { director, pub, calls } = await play(config, c => {
    if (c.kind === 'plot') return text('密谋原文' + c.round + '，' + c.id + '号。')
    if (c.kind === 'knife' && c.day <= 2) return choose(c, villagers[pack.indexOf(c.id) % 2])
  })
  const knives = director.filter(f => f.observer.fx === 'knife').map(f => f.observer)
  assert.deepEqual(knives.slice(0, 2).map(f => f.source), pack.slice(0, 2))
  assert.deepEqual(knives.slice(0, 2).map(f => f.target), villagers.slice(0, 2))
  assert.deepEqual(knives[0].pack, [...pack.slice(1), pack[0]])
  assert.deepEqual(knives[2].pack, knives[1].pack)
  assert.ok(!('target' in knives[2]))
  assert.doesNotMatch(JSON.stringify(pub), /密谋原文|dialogue/)
  for (const f of director.filter(f => f.observer.fx === 'plot')) {
    assert.deepEqual(f.observer.dialogue.map(d => d.id), f.observer.pack)
  }
  for (const c of calls) {
    if (c.me.role !== '狼人') assert.doesNotMatch(JSON.stringify(c.me), /密谋原文|teammates/)
    if (c.day === 1 && c.kind === 'plot') assert.equal(c.me.nights[0]?.plots.length || 0, c.round - 1)
    if (c.day === 1 && c.kind === 'knife') assert.equal(c.me.nights[0].plots.length, 2)
  }
})

test('守卫离场无续守，空守清除禁令，重复查验只交付阵营', async () => {
  const config = { n: 8 }
  const { guard, villagers: [a], wolves: [wolf] } = setup(config)
  const { nights } = await play(config, c => {
    if (c.day === 1 && c.kind === 'guard') return choose(c, a)
    if (c.kind === 'knife') return choose(c, c.day === 1 ? guard : c.day === 2 ? a : null)
  })
  assert.equal(nights[0].guard, a)
  assert.ok(!('guard' in nights[1]))
  assert.deepEqual(nights[1].deaths, [{ id: a, cause: '刀死' }])
  const { calls, nights: more } = await play(config, c => {
    if (c.kind === 'guard' && c.day !== 2) return choose(c, a)
    if (c.kind === 'check') return choose(c, wolf)
    if (c.kind === 'vote' && c.day === 2) return choose(c, wolf)
  })
  const turns = calls.filter(c => c.kind === 'guard')
  assert.ok(!choose(turns[1], a))
  assert.ok(choose(turns[2], a))
  assert.ok(!('guard' in more[1]))
  assert.equal(more[2].guard, a)
  assert.deepEqual(calls.find(c => c.kind === 'check' && c.day === 2).me.checks, [{ day: 1, target: wolf, result: '狼人' }])
})

test('三档自救、仅首夜不顺延、原始刀口与空刀、盲毒、双空瓶不请求', async () => {
  for (const self of SELF) {
    const config = { n: 7, self }
    const { witch } = setup(config)
    for (const day of [1, 2]) {
      const { calls } = await play(config, c => c.day === day && c.kind === 'knife' && choose(c, witch))
      const turn = calls.find(c => c.kind === 'medicine' && c.day === day)
      assert.equal(turn.me.knife, witch)
      assert.equal(turn.choices.some(v => v.action === '救'), self === '全程' || day === 1 && self === '仅首夜')
      if (day === 2) assert.equal(calls.find(c => c.kind === 'medicine').me.knife, '空刀')
    }
  }
  const { villagers: [a, b] } = setup({ n: 8 })
  const { calls, nights } = await play({ n: 8 }, c => {
    if (c.day === 1 && c.kind === 'knife') return choose(c, a)
    if (c.kind === 'medicine') return c.day === 1 ? selected('救', a) : selected('毒', b)
  })
  const meds = calls.filter(c => c.kind === 'medicine')
  assert.equal(meds.length, 2)
  assert.ok(!('knife' in meds[1].me))
  assert.equal(meds[1].me.notices.length, 1)
  assert.equal(nights[0].save, a)
  assert.equal(nights[1].poison, b)
})

for (const cause of ['毒死', '奶穿死', '刀死', '放逐']) {
  test('猎人' + cause + '的遗言、枪权和整批判定', async () => {
    const config = { n: 10 }
    const { hunter, guard, wolves: [wolf], villagers: [a] } = setup(config)
    const { director, calls, pub, nights } = await play(config, c => {
      if (c.day !== (cause === '放逐' ? 2 : 1)) return
      if (cause === '放逐' && c.kind === 'vote') return choose(c, hunter)
      if (cause !== '放逐' && c.kind === 'knife') return choose(c, hunter)
      if (['奶穿死','毒死'].includes(cause) && c.kind === 'guard') return choose(c, hunter)
      if (c.kind === 'medicine') {
        if (cause === '奶穿死') return selected('救', hunter)
        if (cause === '毒死') return selected('毒', hunter)
        if (cause === '刀死') return selected('毒', a)
      }
      if (c.kind === 'shot') return choose(c, wolf)
    })
    if (cause !== '放逐') assert.equal(nights[0].deaths.find(d => d.id === hunter).cause, cause)
    if (cause === '奶穿死') {
      const { observer } = director.find(f => f.observer.fx === 'clash')
      assert.equal(observer.guardian, guard)
      assert.equal(observer.clash, true)
    }
    const shots = calls.filter(c => c.kind === 'shot')
    const words = pub.filter(f => f.phase === 'last')
    assert.equal(words.length, cause === '刀死' ? 2 : 1)
    assert.ok(words.some(f => f.speaker === hunter))
    assert.ok(!pub.some(f => f.thinking && f.title.includes('猎人')))
    if (['奶穿死','毒死'].includes(cause)) {
      assert.equal(shots.length, 0)
      assert.ok(!pub.some(f => f.phase === 'shot'))
    } else {
      assert.equal(shots.length, 1)
      const shot = pub.find(f => f.phase === 'shot')
      assert.deepEqual(shot.shot, [hunter, wolf])
      assert.ok(words.every(f => f.seq < shot.seq))
      assert.equal(shot.quiet, 0)
      assert.equal(pub.find(f => f.phase === 'night' && f.day === shot.day + 1).quiet, 0)
      if (cause === '刀死') assert.ok(!choose(shots[0], a))
    }
  })
}

test('同批清狼与末神死亡先结枪决，枪杀最后一人全灭和局', async () => {
  const config = { n: 5, gods: ['猎人'] }
  const { hunter, villagers, wolves: [wolf] } = setup(config)
  const targets = [...villagers, hunter]
  const { end, pub } = await play(config, c => {
    if (c.kind === 'knife') return choose(c, targets[c.day - 1])
    if (c.kind === 'shot') return choose(c, wolf)
  })
  assert.equal(end.result, '和局')
  assert.deepEqual(end.alive, [])
  assert.equal(pub.at(-2).phase, 'shot')
  assert.equal(pub.filter(f => f.phase === 'last').length, 1)
})

test('竞选全退、单人留选、全员留选无票箱、平票和全弃无徽', async () => {
  for (const mode of ['全退', '单人', '全留', '平票', '全弃']) {
    const { pub } = await play({ n: 7, sheriff: true }, c => {
      if (c.kind === 'run' && (mode === '全留' || c.id < 4)) return selected('参选')
      if (c.kind === 'stay' && (mode === '全留' || c.id === 1 && mode !== '全退' ||
          c.id === 2 && ['平票','全弃'].includes(mode))) return selected('留选')
      if (mode === '平票' && c.kind === 'elect' && c.id <= 4) return choose(c, c.id - 2)
    })
    const result = pub.find(f => f.phase === 'badge')
    assert.equal(result.badge, mode === '单人' ? 1 : 0)
    assert.deepEqual(result.ballots, [])
    const elect = pub.filter(f => f.kind === 'elect')
    if (mode === '全留') assert.match(result.line, /无选民/)
    if (['全留','全退','单人'].includes(mode)) assert.equal(elect.length, 0)
    else {
      assert.deepEqual(elect.map(f => f.phase), ['waiting', 'reveal'])
      assert.deepEqual(elect[0].voters, [3,4,5,6,7])
      assert.deepEqual(elect[1].ballots[0].excluded, [1,2])
      assert.deepEqual(elect[1].ballots[0].leaders, mode === '平票' ? [1,2] : [])
    }
    assert.deepEqual(pub.filter(f => f.phase === 'campaign').map(f => f.speaker), pub.find(f => f.phase === 'run').candidates)
  }
})

test('警长初票与复票 1.5，枪下持徽者交徽，次夜撕徽', async () => {
  const config = { n: 9, sheriff: true }
  const { hunter, villagers: [chief, next], wolves: [wolf, a] } = setup(config)
  const { pub, calls } = await play(config, c => {
    if (c.kind === 'run' && [chief, a].includes(c.id)) return selected('参选')
    if (c.kind === 'stay') return selected('留选')
    if (c.kind === 'elect') return choose(c, chief)
    if (c.kind === 'vote' && c.day === 1 && c.id === chief) return choose(c, wolf)
    if (c.kind === 'vote' && c.day === 2 && [chief, next].includes(c.id)) return choose(c, a)
    if (c.kind === 'vote' && c.day === 3 && c.id === next) return choose(c, hunter)
    if (c.kind === 'shot') return choose(c, chief)
    if (c.kind === 'transfer' && c.id === chief) return choose(c, next)
    if (c.kind === 'knife' && c.day === 4) return choose(c, next)
  })
  const votes = pub.filter(f => f.phase === 'reveal')
  assert.ok(votes[0].ballots[0].votes.every(v => v.weight === 1))
  assert.equal(votes[1].ballots[0].totals[wolf], 1.5)
  assert.equal(votes[2].ballots[0].totals[a], 2.5)
  assert.deepEqual(pub.filter(f => f.phase === 'transfer').map(f => [f.source, f.target, f.fx]),
    [[chief, next, 'transfer'], [next, 0, 'tear']])
  const [first] = calls.filter(c => c.kind === 'transfer')
  assert.ok(!choose(first, hunter) && !choose(first, chief))
  const { pub: runoff } = await play({ n: 7, sheriff: true }, c => {
    if (c.kind === 'run' && c.id === 7) return selected('参选')
    if (c.kind === 'stay') return selected('留选')
    if (c.kind === 'vote' && c.day === 1 && c.id <= 2) return choose(c, 3 - c.id)
    if (c.kind === 'revote' && c.id === 7) return choose(c, 1)
  })
  assert.equal(runoff.find(f => f.phase === 'reveal' && f.kind === 'revote').ballots[1].totals[1], 1.5)
})

test('互邀仅一对时按当日轮序对质，复票逐人核对改投、改弃和弃转投', async () => {
  const { pub } = await play({ n: 7, focus: true }, c => {
    if (c.kind === 'invite' && c.id <= (c.day === 1 ? 2 : 4)) return choose(c, c.id % 2 ? c.id + 1 : c.id - 1)
    if (c.kind === 'vote') return choose(c, [0, 2, 1, 1, 2, 0, 0, 0][c.id])
    if (c.kind === 'revote' && c.day === 1) return choose(c, [0, 0, 0, 2, 0, 1, 0, 0][c.id])
  })
  const duel = pub.filter(f => f.phase === 'focus')
  assert.equal(duel.length, 2)
  assert.ok(duel.every(f => f.day === 1))
  assert.deepEqual(duel.map(f => f.speaker), duel[0].order.filter(id => id <= 2))
  assert.deepEqual(duel[0].pair, duel.map(f => f.speaker))
  const reveals = pub.filter(f => f.phase === 'reveal' && f.kind === 'revote')
  assert.equal(reveals.length, 2)
  const [a, b] = reveals.map(f => f.ballots[1])
  assert.deepEqual(a.excluded, [1, 2])
  assert.deepEqual(a.changes, [{ id: 3, target: 2, weight: 1 }, { id: 4, target: 0, weight: 0 }, { id: 5, target: 1, weight: 1 }])
  assert.deepEqual(b.leaders, [])
  assert.ok(b.votes.every(v => !v.weight))
  assert.equal(pub.at(-1).result, '和局')
  assert.equal(pub.filter(f => f.phase === 'pk').length, 4)
})

test('全员上台不复投，保留初票，空轮照常结算', async () => {
  const { pub, end } = await play({ n: 5 }, c => c.kind === 'vote' && choose(c, c.id % 5 + 1))
  assert.equal(pub.filter(f => f.phase === 'pk').length, 10)
  assert.ok(!pub.some(f => f.kind === 'revote'))
  assert.equal(end.ballots.length, 1)
  assert.match(pub.at(-2).line, /全员上台，无选民/)
  assert.equal(end.quiet, 2)
})

test('公开推演先于调用，四路并发且无局部票型，通道故障停在原纠错请求', async () => {
  const hold = Promise.withResolvers()
  const seen = [], history = []
  let count = 0, maximum = 0, failed = false
  const engine = new GameEngine({ config: { n: 7 }, pace: quick(), seed, voice: false,
    onFrame: (view, frame) => { if (view === 'public') history.push(frame) },
    invoke: fake(async c => {
      if (c.kind !== 'vote' || c.day !== 1) return
      seen.push({ id: c.id, turn: c.turn.id, feedback: c.feedback, frame: history.at(-1), pub: c.pub })
      count++
      maximum = Math.max(count, maximum)
      await hold.promise
      count--
      if (c.id === 1) {
        if (!c.feedback) return selected('投', 99)
        if (!failed) { failed = true; throw new Error('主备均断线') }
        return selected('投', 99)
      }
    }) })
  const done = engine.run()
  await until(() => seen.length === 4)
  assert.equal(maximum, 4)
  const waiting = history.at(-1)
  assert.equal(waiting.phase, 'waiting')
  assert.deepEqual(waiting.thinking.seats, ids(7))
  assert.deepEqual(waiting.ballots, [])
  hold.resolve()
  await until(() => engine.fault)
  assert.match(engine.fault.message, /主备均断线/)
  assert.equal(history.at(-1), waiting)
  assert.ok(engine.hub.takeover(2) === false)
  assert.equal(engine.retry(), true)
  await done
  const retries = seen.filter(c => c.id === 1)
  assert.equal(retries.length, 4)
  assert.equal(new Set(retries.map(c => c.turn)).size, 1)
  assert.equal(retries[1].feedback, retries[2].feedback)
  assert.match(retries[3].feedback, /第2次提交非法/)
  assert.equal(seen.filter(c => c.id !== 1).length, 6)
  for (const item of seen) {
    assert.equal(item.frame, waiting)
    assert.deepEqual(item.pub, seen[0].pub)
  }
  assert.equal(history[waiting.seq].ballots[0].votes[0].target, 0)
})

test('手动、暂停、倍速和单幕预演，推演与待决立即送达，停止丢弃未发幕', async () => {
  const pace = new DirectorPace({ measure: () => 8 })
  const frames = []
  const show = (id, frame = {}, preload = false) => pace.show(frame, () => frames.push(id), { preload })
  assert.ok(displayMs({ line: '甲' }, 5) >= 5000)
  assert.ok(displayMs({ line: '甲'.repeat(60) }) >= 10000)
  await show(1, {}, true)
  const second = show(2)
  assert.equal(pace.state.buffered, true)
  pace.pause()
  await show(3, { thinking: {} })
  await show(4, { seat: { turn: {} } })
  assert.deepEqual(frames, [1, 3, 4])
  pace.step()
  await wait(1)
  assert.deepEqual(frames, [1, 3, 4, 2])
  pace.setMode('auto')
  pace.setSpeed(0.5)
  await wait(20)
  assert.equal(pace.state.waiting, true)
  pace.setSpeed(2)
  pace.resume()
  await second
  assert.throws(() => pace.setSpeed(3))
  assert.throws(() => pace.setMode('无效'))
  pace.setMode('manual')
  await show(5, {}, true)
  const hidden = show(6)
  pace.stop()
  await hidden
  assert.deepEqual(frames, [1,3,4,2,5])
})

class Response extends EventEmitter {
  headers = {}
  chunks = []
  frames = []
  setHeader(name, value) { this.headers[name.toLowerCase()] = value }
  writeHead(status, headers = {}) {
    this.headersSent = true
    this.status = status
    for (const [k, v] of Object.entries(headers)) this.setHeader(k, v)
    return this
  }
  write(chunk) {
    this.chunks.push(Buffer.from(chunk))
    const data = chunk.toString().match(/^data: (.+)$/m)
    if (data) this.frames.push(JSON.parse(data[1]))
    return true
  }
  end(chunk) {
    if (chunk) this.write(chunk)
    this.destroyed = true
    this.emit('close')
  }
  get data() { return Buffer.concat(this.chunks) }
  get json() { return JSON.parse(this.data.toString()) }
  get latest() { return this.frames.at(-1) }
}

const origin = 'http://127.0.0.1:3900'
const admin = { 'x-admin-token': '测试管理员' }
async function request(app, url, { method, data, headers = {}, remoteAddress = '127.0.0.1' } = {}) {
  const req = Readable.from(data === undefined ? [] : [JSON.stringify(data)])
  Object.assign(req, { url, method: method || (data ? 'POST' : 'GET'), socket: { remoteAddress },
    headers: { host: '127.0.0.1:3900', origin, 'content-type': 'application/json', ...headers } })
  const res = new Response()
  await app(req, res)
  return res
}
async function temp(t, close) {
  const path = await mkdtemp(join(tmpdir(), 'salt-stage2-'))
  t.after(async () => {
    try { await close() } finally { await rm(path, { recursive: true, force: true }) }
  })
  return path
}
function wav() {
  const buffer = Buffer.alloc(44 + 882)
  buffer.write('RIFF')
  buffer.writeUInt32LE(buffer.length - 8, 4)
  buffer.write('WAVEfmt ', 8)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(44100, 24)
  buffer.writeUInt32LE(88200, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(882, 40)
  return buffer
}
const ttsClient = {
  health: async () => ({ ok: true, ready: true }),
  async synthesize({ text, outputPath }) {
    await writeFile(outputPath, wav())
    return { ok: true, duration: 0.01, sampleRate: 44100, cues: [[0, text]] }
  }
}
async function harness(t, options = {}) {
  const replayRoot = await temp(t, () => app.close())
  const app = createApp({ adminToken: admin['x-admin-token'], replayRoot, ttsClient, measure: () => 0,
    invoke: fake(), healthCheck: async ({ activeProbe }) => Object.fromEntries(
      ['codex', 'agy', 'codebuddy', 'doubao'].map(name => [name, { probe: activeProbe }])), ...options })
  const api = (path, data, method) => request(app, '/api/' + path, { data, method, headers: admin })
  const control = (action, speed) => api('director/control', { action, speed })
  return { app, api, control, replayRoot }
}
function ballot(frame, choice, note) {
  return { v: 2, version: 2, game: frame.game, seat: frame.seat.id, turn: frame.seat.turn.id, choice, note }
}

test('静态入口、同源和管理权限，多标签查询凭证优先，重连最新帧，透视立即禁接管', async t => {
  const { app, api, control } = await harness(t)
  const entry = await request(app, '/')
  assert.equal(entry.status, 200)
  assert.match(entry.data.toString(), /盐湖之下/)
  assert.match(entry.headers['set-cookie'], /HttpOnly/)
  const cookie = entry.headers['set-cookie'].split(';')[0]
  assert.equal((await request(app, '/api/session', { headers: { cookie } })).json.admin, true)
  assert.equal((await request(app, '/api/session', { headers: { cookie, referer: origin + '/?stream=受限' } })).status, 403)
  assert.equal((await request(app, '/api/state?s=学生', { headers: { cookie } })).status, 403)
  for (const path of ['/api/state','/api/session','/api/replays','/api/health','/api/games','/api/takeover','/api/director/control']) {
    assert.equal((await request(app, path)).status, 403)
  }
  for (const path of ['/?stream=%2Fgame%2Fevents%3Fs%3Dabc', '/?s=abc', '/?view=seat', '/js/protocol.js']) {
    const res = await request(app, path)
    assert.equal(res.status, 200)
    assert.ok(!res.headers['set-cookie'])
  }
  assert.ok(!(await request(app, '/', { remoteAddress: '192.168.1.2' })).headers['set-cookie'])
  assert.equal((await request(app, '/%2e%2e/server/index.js')).status, 403)
  assert.equal((await request(app, '/missing.js')).status, 404)
  assert.match((await request(app, '/js/protocol.js')).headers['content-type'], /javascript/)
  assert.equal((await api('games', { config: { n: 99 } })).status, 400)
  const health = (await api('health?active=1')).json
  assert.equal(Object.keys(health.cli).length, 4)
  assert.equal(health.cli.codex.probe, true)
  assert.equal(health.tts.ready, true)
  const { links, game, canTakeover } = (await api('games', { preview: true, pace: 'manual', seed })).json
  assert.equal(canTakeover, true)
  assert.ok(!links.seat)
  assert.notEqual(links.director, links.public)
  assert.equal((await api('replays/' + game + '?view=director')).status, 403)
  const director = await request(app, links.director)
  assert.match(director.headers['content-type'], /event-stream/)
  assert.equal(director.latest.phase, 'ready')
  assert.ok(director.latest.observer)
  director.end()
  assert.equal((await api('state')).json.directorPeeked, true)
  assert.equal((await api('takeover', { seat: 1 })).status, 409)
  const ticket = director.headers['set-cookie'].split(';')[0]
  const portal = await request(app, links.public, { headers: { cookie: ticket } })
  assert.ok(!portal.latest.observer)
  assert.equal((await request(app, '/game/events?s=假', { headers: { cookie: ticket } })).status, 403)
  assert.equal((await request(app, links.director, { headers: { origin: 'http://example.net' } })).status, 403)
  await control('step')
  await until(() => portal.latest.phase === 'night')
  const resumed = await request(app, '/game/events', { headers: { cookie: ticket } })
  assert.equal(resumed.frames.length, 1)
  assert.equal(resumed.latest.seq, 2)
  await control('step')
  await until(() => resumed.latest.observer?.fx === 'plot' && app.state().pace.buffered)
  assert.equal(resumed.latest.seq, 3)
  assert.equal(portal.latest.seq, 2)
  assert.equal((await control('pause')).json.pace.paused, true)
  assert.equal((await control('speed', 2)).json.pace.speed, 2)
  assert.equal((await control('speed', 3)).status, 400)
  assert.equal((await control('resume')).json.pace.paused, false)
  const next = (await api('games', { human: 1, preview: true })).json
  assert.ok(resumed.destroyed && !portal.destroyed)
  assert.equal(portal.latest.game, next.game)
  assert.equal(portal.latest.seq, 1)
  assert.ok(!portal.latest.seat && !portal.latest.observer)
  assert.equal((await request(app, links.director)).status, 403)
  assert.equal((await request(app, links.public)).status, 403)
  assert.equal((await request(app, next.links.public)).latest.seq, 1)
  assert.equal((await control('stop')).json.status, 'stopped')
})

test('真人狼同时收件、非法两退三兜底、锁定幂等、私记隔离、整夜仅本人回合', async t => {
  const config = { n: 7 }
  const { wolves: [human, mate] } = setup(config)
  const gate = Promise.withResolvers()
  let opened = false
  const { app, api, control } = await harness(t, { invoke: fake(async c => {
    if (c.id === mate && c.kind === 'plot' && c.day === 1 && c.round === 1) {
      opened = true
      await gate.promise
      return text('同伴唯一私密原话')
    }
  }) })
  const init = (await api('games', { config, human, seed, preview: true, pace: 'manual' })).json
  const links = init.links
  assert.ok(!links.director)
  const pub = await request(app, links.public)
  const seat = await request(app, links.seat)
  const cookie = seat.headers['set-cookie'].split(';')[0]
  const post = async (data, url = links.seat, headers) => (await request(app, url, { data, headers })).status
  await control('auto')
  await until(() => opened && seat.latest.seat.turn)
  const turn = seat.latest
  assert.equal(turn.phase, 'night')
  assert.equal(turn.seat.turn.kind, 'plot')
  assert.doesNotMatch(JSON.stringify(turn), /同伴唯一私密原话/)
  const invalid = ballot(turn, { action: '发言', text: '  ' })
  const seq = pub.latest.seq
  assert.equal(await post(invalid, links.public, { cookie }), 403)
  assert.equal(await post(invalid, links.seat, { origin: 'http://localhost:8000' }), 403)
  assert.equal(await post(invalid, links.seat, { origin: undefined }), 403)
  assert.equal(await post({ ...invalid, seat: mate }), 403)
  assert.equal(await post({ ...invalid, game: '错局' }), 409)
  assert.equal(await post({ ...invalid, v: 3 }), 409)
  assert.equal(await post({ ...invalid, turn: '过期' }), 409)
  assert.equal(seat.latest.seq, turn.seq)
  for (let i = 1; i <= 2; i++) {
    assert.equal(await post(invalid, '/game/events', { cookie }), 204)
    assert.equal(seat.latest.seq, turn.seq + i)
    const updated = seat.latest.seat.turn
    assert.equal(updated.id, invalid.turn)
    assert.equal(updated.attempts, i)
    assert.match(updated.error, /不能为空/)
    assert.deepEqual(updated.choices, turn.seat.turn.choices)
    assert.equal(pub.latest.seq, seq)
  }
  assert.equal(await post(invalid), 204)
  assert.ok(!seat.latest.seat.turn)
  assert.match(seat.latest.seat.records.at(-1), /密谋 · 过/)
  const lockedSeq = seat.latest.seq
  assert.equal(await post(invalid), 204)
  assert.equal(seat.latest.seq, lockedSeq)
  assert.equal(pub.latest.seq, seq)
  gate.resolve()
  await until(() => seat.latest.seat.turn)
  assert.match(seat.latest.seat.brief.join(''), /同伴唯一私密原话/)
  const second = seat.latest
  const pass = ballot(second, second.seat.turn.choices[0], '只有本人的私记')
  assert.equal(await post(pass), 204)
  assert.equal(await post(pass), 204)
  assert.equal(await post(invalid), 204)
  await until(() => seat.latest.seat.turn?.kind === 'knife')
  assert.ok(seat.latest.seat.records.some(r => r.includes('只有本人的私记')))
  assert.deepEqual((await request(app, links.seat)).latest, seat.latest)
  while (seat.latest.phase !== 'end') {
    const frame = await until(() => seat.latest.phase === 'end' || seat.latest.seat.turn ? seat.latest : null)
    if (frame.phase === 'end') break
    const { choices } = frame.seat.turn
    assert.equal(await post(ballot(frame, choices[0])), 204)
  }
  await app.getActive().done
  checkFrames(seat.frames, 'seat')
  checkFrames(pub.frames, 'public')
  assert.equal(seat.frames.filter(f => f.day === 1 && f.phase === 'night').length, 1 + 3 * 2 + 2)
  assert.equal(seat.frames.filter(f => f.day === 2 && f.phase === 'night').length, 1 + 3 * 2)
  assert.doesNotMatch(JSON.stringify(pub.frames), /同伴唯一私密原话|只有本人的私记|attempts|turn|observer/)
  const full = (await api('replays/' + init.game + '?view=director')).json
  assert.doesNotMatch(JSON.stringify(full), /只有本人的私记/)
  assert.equal(full.meta.hasHuman, true)
})

test('未透视边界接管继承旧决定、已知查验及心声，锁死旧导演令牌', async t => {
  const config = { n: 7 }
  const { seer, wolves: [wolf] } = setup(config)
  const { app, api, control } = await harness(t, { invoke: fake(c => {
    if (c.kind === 'check') return { choice: choose(c, wolf), monologue: '验狼记录' }
  }) })
  const initial = (await api('games', { seed, config, blindStart: true, pace: 'manual' })).json
  const screen = await request(app, initial.links.public)
  assert.equal(screen.latest.human, 0)
  await control('step')
  await until(() => screen.latest.phase === 'dawn')
  assert.equal((await api('takeover', { seat: 9 })).status, 409)
  const join = await api('takeover', { seat: seer })
  assert.equal(join.status, 200)
  assert.ok(!join.json.links.director)
  assert.equal(screen.latest.human, seer)
  assert.equal((await request(app, initial.links.director)).status, 403)
  assert.equal((await api('takeover', { seat: wolf })).status, 409)
  const seat = await request(app, join.json.seat)
  assert.equal(seat.latest.seq, 1)
  assert.match(seat.latest.seat.brief.join(''), /狼人/)
  assert.match(seat.latest.seat.records.join(''), /验狼记录/)
  assert.match(seat.latest.seat.records.join(''), /查验 · 验/)
  assert.doesNotMatch(JSON.stringify(screen.frames), /验狼记录|查验 · 验/)
  assert.ok(!seat.latest.observer)
  await control('auto')
  await until(() => seat.latest.seat.turn)
  assert.equal(seat.latest.seat.turn.kind, 'speak')
  await control('pause')
  const data = ballot(seat.latest, text('我怀疑' + wolf + '号。'), '接手后的笔记')
  assert.equal((await request(app, join.json.seat, { data })).status, 204)
  assert.ok(!seat.latest.seat.turn)
  await until(() => app.state().pace.buffered)
  assert.ok(!screen.latest.line.includes('我怀疑'))
  await control('resume')
  await until(() => screen.frames.some(f => f.line.includes('我怀疑')))
  assert.doesNotMatch(JSON.stringify(screen.frames), /接手后的笔记/)
  await control('stop')
})

test('私屏夜幕只送本人查验和确认，女巫有解药照见原始刀讯，用后下一夜无刀讯', async t => {
  const config = { n: 8 }
  const { witch, seer, villagers: [target] } = setup(config)
  const { app, api, control } = await harness(t, { invoke: fake(c => {
    if (c.kind === 'knife') return choose(c, target)
  }) })
  for (const human of [seer, witch]) {
    const { links } = (await api('games', { config, seed, human, preview: true })).json
    const seat = await request(app, links.seat)
    await control('auto')
    const turn = await until(() => seat.latest.seat.turn)
    if (human === witch) assert.match(seat.latest.seat.brief[0], /本夜刀口/)
    const choice = human === seer ? choose(turn, target) : selected('救', target)
    await request(app, links.seat, { data: ballot(seat.latest, choice) })
    await until(() => seat.latest.phase !== 'night')
    const night = seat.frames.filter(f => f.phase === 'night')
    assert.equal(night.length, 3)
    const ack = night[2].seat
    assert.ok(!ack.turn)
    if (human === seer) {
      assert.match(ack.brief.join(''), /好人/)
      assert.doesNotMatch(ack.brief.join(''), /平民/)
    } else {
      assert.equal(ack.potions.heal, false)
      while (seat.latest.day === 1 || !seat.latest.seat.turn) {
        const frame = await until(() => seat.latest.seat.turn && seat.latest)
        if (frame.day === 2) break
        await request(app, links.seat, { data: ballot(frame, frame.seat.turn.choices[0]) })
      }
      assert.equal(seat.latest.day, 2)
      assert.doesNotMatch(seat.latest.seat.brief.join(''), /刀/)
      assert.ok(!seat.latest.seat.turn.choices.some(c => c.action === '救'))
    }
    checkFrames(seat.frames, 'seat')
    await control('stop')
  }
})

const spoken = '我相信2号，怀疑3号。' + '今天先核对上一轮的发言和票型。'.repeat(24)
const speechAnswer = { choice: text(spoken), monologue: '心声原文'.repeat(60), tags: ['盘票型','守银水'], voice_emotion: '惊讶' }
function talk(c) {
  if (c.kind === 'speak' && c.id === 1 && c.day === 1) return speechAnswer
}

test('发言推送前录音可读，光弦、分句、心声归档和分段读取，回放删除和路径限制', async t => {
  const synth = []
  const { app, api, control, replayRoot } = await harness(t, {
    invoke: fake(talk), ttsClient: { ...ttsClient, synthesize: async data => {
      synth.push(data)
      return ttsClient.synthesize(data)
    } }
  })
  const { links, game } = (await api('games', { config: { n: 5 }, seed, voice: true, preview: true })).json
  const pub = await request(app, links.public)
  const director = await request(app, links.director)
  const atDelivery = []
  const write = pub.write.bind(pub)
  pub.write = chunk => {
    write(chunk)
    if (pub.latest.audio) atDelivery.push(readFileSync(join(replayRoot, game, 'audio', pub.latest.audio.split('/').at(-1))))
    return true
  }
  assert.equal((await api('replays/' + game, undefined, 'DELETE')).status, 409)
  await control('auto')
  await app.getActive().done
  assert.equal(app.state().status, 'ended')
  assert.equal(synth.length, 1)
  assert.equal(synth[0].voice, preset(5).seats[0].voice)
  assert.equal(synth[0].emotion, '惊讶')
  assert.deepEqual(atDelivery, [wav()])
  const frame = pub.frames.find(f => f.audio)
  assert.equal(frame.audio, '/voice/' + game + '/' + frame.seq + '-1.wav')
  assert.equal(frame.line, spoken)
  assert.equal(frame.history.at(-1).line, spoken)
  assert.deepEqual(frame.cues, [[0, spoken]])
  assert.deepEqual(frame.links, [{ from: 1, to: 2, tone: 'gold' }, { from: 1, to: 3, tone: 'red' }])
  const thoughts = director.frames.find(f => f.audio).observer
  assert.deepEqual(thoughts.tags, speechAnswer.tags)
  assert.equal(thoughts.quote, speechAnswer.monologue)
  assert.equal(thoughts.thoughts[0].quote, speechAnswer.monologue)
  assert.doesNotMatch(JSON.stringify(pub.frames), /心声原文|盘票型|守银水/)
  checkFrames(pub.frames, 'public')
  checkFrames(director.frames, 'director')
  const audio = await request(app, frame.audio)
  assert.equal(audio.status, 200)
  assert.equal(audio.headers['content-type'], 'audio/wav')
  assert.deepEqual(audio.data, wav())
  for (const [range, start, end] of [['bytes=0-43',0,43],['bytes=44-',44,925],['bytes=-20',906,925],['bytes=920-998',920,925]]) {
    const partial = await request(app, frame.audio, { headers: { range } })
    assert.equal(partial.status, 206)
    assert.equal(partial.headers['content-range'], 'bytes ' + start + '-' + end + '/926')
    assert.deepEqual(partial.data, wav().subarray(start, end + 1))
  }
  for (const range of ['bytes=-0', 'bytes=12-1', 'bytes=999-', 'bytes=1-2,5-6']) {
    assert.equal((await request(app, frame.audio, { headers: { range } })).status, 416)
  }
  const [meta] = (await api('replays')).json
  assert.equal(meta.audioCount, 1)
  assert.equal(meta.status, 'ended')
  assert.equal(meta.result, '和局')
  assert.deepEqual(meta.frames, { public: pub.frames.length, director: director.frames.length })
  const offline = createReplayStore(replayRoot)
  assert.deepEqual((await offline.loadReplay(game, 'public')).frames, pub.frames)
  assert.deepEqual((await api('replays/' + game + '?view=director')).json.frames, director.frames)
  assert.equal((await api('replays/' + game + '?view=seat')).status, 400)
  assert.ok(!(await readdir(join(replayRoot, game))).some(name => name.endsWith('.tmp')))
  assert.throws(() => offline.resolveAudioPath('..', '1-1.wav'))
  assert.throws(() => offline.resolveAudioPath(game, '../meta.json'))
  await assert.rejects(offline.deleteReplay('../'))
  await assert.rejects(offline.loadReplay('..'))
  await symlink(join(replayRoot, game), join(replayRoot, 'alias'))
  assert.ok((await request(app, '/voice/alias/' + frame.audio.split('/').at(-1))).status >= 400)
  assert.equal((await request(app, '/voice/..%2F..%2Fetc/1-1.wav')).status, 403)
  assert.equal((await api('replays/' + game, undefined, 'DELETE')).status, 204)
  assert.deepEqual((await api('replays')).json, [])
  assert.equal((await request(app, frame.audio)).status, 404)
})

test('语音关闭、合成异常和录音缺失均仅送完整字幕，服务器重试保留同一待决组', async t => {
  let count = 0, failed = false
  const { app, api, control } = await harness(t, { invoke: fake(c => {
    if (c.kind === 'run' && !failed) { failed = true; throw new Error('主备均断线') }
    return talk(c)
  }), ttsClient: { async synthesize() {
    if (++count === 1) throw new Error('模拟合成故障')
    return { ok: true, duration: 1, cues: [[0, '文件缺失']] }
  } } })
  for (const voice of [true, true, false]) {
    const init = (await api('games', { seed, voice, config: { n: 5, sheriff: true }, pace: 'auto' })).json
    if (!count) {
      await until(() => app.state().fault)
      assert.equal((await api('state')).json.fault.retryable, true)
      assert.equal((await control('retry')).status, 200)
    }
    await app.getActive().done
    const { frames, meta } = (await api('replays/' + init.game)).json
    assert.equal(meta.status, 'ended')
    assert.equal(meta.audioCount, 0)
    const f = frames.find(f => f.line === spoken)
    assert.ok(f && !('audio' in f) && !('cues' in f))
  }
  assert.equal(count, 2)
})

test('真实 TCP 服务、SSE 全局、真人定案和 WAV 分段读取', async t => {
  const replayRoot = await temp(t, () => server.shutdown())
  const server = createServer({ replayRoot, ttsClient, invoke: fake(talk), measure: () => 0 })
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
  } catch (err) {
    if (err.code !== 'EPERM') throw err
    t.skip('沙盒禁止绑定 127.0.0.1:0（EPERM），进程内 HTTP、SSE 与 Range 独立执行')
    return
  }
  const base = 'http://127.0.0.1:' + server.address().port
  const html = await fetch(base)
  assert.equal(html.status, 200)
  const cookie = html.headers.get('set-cookie').split(';')[0]
  await html.text()
  const post = (path, data) => fetch(base + path, { method: 'POST',
    headers: { cookie, origin: base, 'content-type': 'application/json' }, body: JSON.stringify(data) })
  const launch = await post('/api/games', { seed, human: 2, config: { n: 5 }, preview: true })
  assert.equal(launch.status, 201)
  const { links } = await launch.json()
  const sse = await fetch(base + links.seat)
  assert.equal(sse.status, 200)
  assert.match(sse.headers.get('content-type'), /event-stream/)
  const reader = sse.body.pipeThrough(new TextDecoderStream()).getReader()
  const frames = []
  let pending = ''
  await post('/api/director/control', { action: 'auto' })
  try {
    while (frames.at(-1)?.phase !== 'end') {
      const { value, done } = await reader.read()
      assert.ok(!done)
      pending += value
      const packets = pending.split('\n\n')
      pending = packets.pop()
      for (const packet of packets) {
        const raw = packet.match(/^data: (.+)$/m)
        if (!raw) continue
        const frame = JSON.parse(raw[1])
        frames.push(frame)
        if (frame.seat.turn) {
          const choice = frame.seat.turn.choices[0]
          assert.equal((await post(links.seat, ballot(frame, choice))).status, 204)
        }
      }
    }
  } finally { await reader.cancel() }
  checkFrames(frames, 'seat')
  const speech = frames.find(f => f.audio)
  const clip = await fetch(base + speech.audio, { headers: { Range: 'bytes=0-43' } })
  assert.equal(clip.status, 206)
  assert.equal(clip.headers.get('content-range'), 'bytes 0-43/926')
  assert.deepEqual(Buffer.from(await clip.arrayBuffer()), wav().subarray(0, 44))
})

test('入夜边界接管，换席不重复入夜，离场后不得再接管', async t => {
  const config = { n: 7 }
  const { wolves: [wolf], villagers: [victim] } = setup(config)
  const { app, api, control } = await harness(t, { invoke: fake(c => c.kind === 'knife' && choose(c, victim)) })
  const initial = (await api('games', { config, seed, blindStart: true })).json
  const screen = await request(app, initial.links.public)
  assert.equal(screen.latest.phase, 'night')
  const join = await api('takeover', { seat: wolf })
  assert.equal(join.status, 200)
  assert.equal(screen.latest.human, wolf)
  const seat = await request(app, join.json.links.seat)
  await control('step')
  await until(() => seat.latest.seat.turn)
  assert.equal(seat.latest.seat.turn.kind, 'plot')
  assert.equal(seat.latest.phase, 'night')
  assert.equal(seat.latest.human, wolf)
  assert.equal(screen.frames.filter(f => f.phase === 'night').length, 1)
  checkFrames(screen.frames, 'public')
  checkFrames(seat.frames, 'seat')
  const second = (await api('games', { config, seed, blindStart: true })).json
  await control('step')
  await until(() => screen.latest.phase === 'dawn')
  assert.equal(screen.latest.game, second.game)
  assert.ok(!screen.latest.alive.includes(victim))
  assert.equal((await api('takeover', { seat: victim })).status, 409)
  assert.equal((await api('takeover', { seat: wolf })).status, 200)
})

test('暂停中未发布的录音不能猜取，停局换场和重新打开归档后依旧不放行', async t => {
  const gate = Promise.withResolvers()
  let output
  const { app, api, control, replayRoot } = await harness(t, { invoke: fake(talk), ttsClient: {
    async synthesize(payload) {
      output = payload.outputPath
      await gate.promise
      return ttsClient.synthesize(payload)
    }
  } })
  const init = (await api('games', { config: { n: 5 }, seed, pace: 'auto' })).json
  await until(() => output)
  await control('pause')
  gate.resolve()
  await until(() => app.state().pace.buffered)
  const file = output.split('/').at(-1)
  const url = '/voice/' + init.game + '/' + file
  assert.equal((await request(app, url)).status, 404)
  assert.equal((await api('takeover', { seat: 1 })).status, 409)
  await api('games', { preview: true })
  assert.equal((await request(app, url)).status, 404)
  const archive = await createReplayStore(replayRoot).loadReplay(init.game, 'public')
  assert.equal(archive.meta.status, 'stopped')
  assert.equal(archive.meta.audioCount, 0)
  assert.ok(!archive.frames.some(f => f.audio))
})

test('故障期间保留真人已锁定暗票，重试仅发给原故障席，待决组不可接管', async t => {
  const config = { n: 5 }
  const { villagers: [human, other] } = setup(config)
  let failed = false
  const { app, api, control } = await harness(t, { invoke: fake(c => {
    if (!failed && c.kind === 'vote' && c.id === other) {
      failed = true
      throw new Error('模拟并发通道故障')
    }
  }) })
  const { links } = (await api('games', { config, seed, human, preview: true })).json
  const seat = await request(app, links.seat)
  const screen = await request(app, links.public)
  await control('auto')
  await until(() => seat.latest.seat.turn?.kind === 'speak')
  await request(app, links.seat, { data: ballot(seat.latest, selected('过')) })
  await until(() => app.state().fault)
  assert.equal(seat.latest.seat.turn.kind, 'vote')
  const pending = screen.latest
  assert.deepEqual(pending.thinking.seats, ids(5))
  const vote = ballot(seat.latest, selected('投', other))
  assert.equal((await request(app, links.seat, { data: vote })).status, 204)
  assert.equal((await request(app, links.seat, { data: vote })).status, 204)
  assert.equal(screen.latest, pending)
  assert.equal((await api('takeover', { seat: other })).status, 409)
  await control('retry')
  const result = await until(() => screen.frames.find(f => f.phase === 'reveal'))
  assert.equal(result.ballots[0].votes.find(v => v.id === human).target, other)
  assert.equal(result.ballots[0].votes.length, 5)
  assert.deepEqual(result.ballots[0].leaders, [other])
})

test('五至十二席混合行动与协议纯核逐批对照，含轮序反转、警长、对质和夜行', async () => {
  for (let n = 5; n <= 12; n++) {
    const config = { ...preset(n), sheriff: true, focus: true, self: SELF[n % 3] }
    const deal = dealCards(config, seed)
    function script(kind, id, day, options, round) {
      if (kind === 'plot') return text('第' + round + '轮密谋。')
      if (kind === 'run') return options[id % 2]
      if (kind === 'stay') return options[1]
      if (kind === 'invite') return options.find(c => id <= 2 && c.target === 3 - id) || options[0]
      if (options[1]?.action === '发言') return text('我是' + id + '号，我相信2号，怀疑3号。')
      const code = day * 37 + id * 13 + n * 17 + kind.charCodeAt(0)
      return options[code % options.length]
    }
    const reference = [...match(config, { deal: { ...deal, game: '离线' }, annotate: () => ({}),
      decide: (kind, id, s, options) => script(kind, id, s.day, options, s.round) })]
    const { director } = await play(config, c => script(c.kind, c.id, c.day, c.choices, c.round))
    const comparable = f => {
      const { game, seq, observer, ...fields } = f
      const { line, fx, source, target, role, inspectResult, guardian, dialogue } = observer
      const history = fields.history.map(h => Object.fromEntries(Object.entries(h).filter(([, v]) => v != null)))
      return JSON.parse(JSON.stringify({ ...fields, history,
        observer: { line, fx, source, target, role, inspectResult, guardian, dialogue } }))
    }
    const actual = director.filter(f => !f.thinking || f.phase === 'waiting')
    assert.equal(actual.length, reference.length)
    for (const [i, frame] of reference.entries()) assert.deepEqual(comparable(actual[i]), comparable(frame))
  }
})
