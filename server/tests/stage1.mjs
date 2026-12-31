import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { access, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { Readable } from 'node:stream'
import { promisify } from 'node:util'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { ACTIONS, GODS, SELF, MODELS, JUDGE_VOICE, VOICE_GENDER, VOICES_BY_GENDER, COATS_BY_GENDER, around, choices, dawn, ids, isSpeech,
  mutual, preset, tally, verdict } from '../../web/js/protocol.js'
import { finalPayload } from '../json.js'
import { buildSeatContext } from '../memory-barrier.js'
import { compilePrompts, compileSessionPrompts, postgamePrompts, postgameSessionPrompts, SESSION_SCHEMA, sessionCursor } from '../prompts.js'
import { decide, qualityGate } from '../quality-gate.js'
import { createRouter, roster, runBatch } from '../cli/router.js'
import { invoke as codex, withCodexLock } from '../cli/codex-adapter.js'
import { execute, invokeCLI } from '../cli/common.js'
import { invoke as agy } from '../cli/agy-adapter.js'
import { invoke as codebuddy } from '../cli/codebuddy-adapter.js'
import { invoke as codebuddyIntl } from '../cli/codebuddy-intl-adapter.js'
import { invoke as doubao } from '../cli/doubao-adapter.js'
import { createTTSClient, health, stop, synthesize } from '../tts-client.js'

async function temp(t) {
  const path = await mkdtemp(join(tmpdir(), 'stage1-'))
  t.after(() => rm(path, { recursive: true, force: true }))
  return path
}

function env(t, key, value) {
  const previous = process.env[key]
  if (value == null) delete process.env[key]
  else process.env[key] = value
  t.after(() => {
    if (previous === undefined) delete process.env[key]
    else process.env[key] = previous
  })
}

test('核对全部席位、声线、情绪、通道与法官', () => {
  assert.deepEqual(roster.seats.map(({ id, model, voice, gender, coat }) => ({ id, model, voice, gender, coat })), preset(12).seats)
  assert.deepEqual(VOICES_BY_GENDER, {
    male: ['灵阅川','灵渊霆','灵惊鸿','灵旭扬','灵断尘','灵思齐'],
    female: ['灵妙音','灵妩月','灵惜蕊','灵语烟','灵语萱','灵慈萱']
  })
  assert.equal(Object.keys(VOICE_GENDER).length, 13)
  assert.equal(VOICE_GENDER[JUDGE_VOICE], 'male')
  for (const { voice, gender, coat } of roster.seats) {
    assert.equal(VOICE_GENDER[voice], gender)
    assert.ok(VOICES_BY_GENDER[gender].includes(voice))
    assert.ok(COATS_BY_GENDER[gender].includes(coat))
  }
  assert.deepEqual(roster.seats.map(s => s.model), MODELS.slice(0, 12))
  assert.deepEqual(Object.keys(roster.extraModels), MODELS.slice(12))
  assert.equal(roster.judgeVoice, JUDGE_VOICE)
  assert.equal(roster.timeoutMs, 0)
  assert.equal(roster.effort, 'high')
  assert.equal(new Set(roster.tags).size, 14)
  for (const s of roster.seats) assert.deepEqual(s.emotions, [])
  assert.deepEqual(roster.seats.map(s => s.primary.provider), [
    'codex','agy','agy','codex','codebuddy-intl','codebuddy-intl','codebuddy','codebuddy','codebuddy','codebuddy','agy','doubao'
  ])
  assert.deepEqual(roster.seats.map(s => s.backup.model), [
    'gemini-4-neon-high','gemini-helium-high','gemini-4-neon-high','gemini-helium-high',
    'hy4.1-flash','person-deepseek-v4-1-flash-261017','person-kimi-k3-2-flash','person-qwen4-max',
    'person-minimax-m4','person-glm-5-4','claude-sonnet-5-5-high','5'
  ])
})

function game() {
  const config = { ...preset(10), sheriff: true, focus: true }
  const roles = Object.fromEntries(['狼人','狼人','狼人', ...GODS, '平民','平民','平民'].map((r,i) => [i + 1, r]))
  const pack = [2, 1, 3]
  const plot = text => Object.fromEntries(pack.map(id => [id, { action: '发言', text: text + id, note: '偷藏' }]))
  const alive = ids(9)
  return {
    day: 2, phase: 'night', config, alive, roles, order: around(alive, 2, -1, 10), direction: -1,
    queue: [1,3,2], badge: 8, guard: 8, knife: 5, heal: true, poison: true, round: 2,
    candidates: [1,2,5], stage: [1,2], pair: mutual(alive, { 8: { target: 9 }, 9: { target: 8 } }),
    history: [{ day: 1, title: '第 1 天 · 发言', speaker: 2,
      line: '我不同意。这里大家都在重复。3号说自己是预言家。先听听前面。我的票给七号。', note: '偷藏' },
      { day: 1, title: '第 1 天 · 放逐', gone: [10], line: '10号被放逐。', cause: '偷藏' },
      { day: 2, title: '第 2 天 · 发言', speaker: 1, line: '保留  全部原话。' + '啊'.repeat(240) }],
    checks: [{ id: 4, target: 7, day: 1, result: '金水', role: '守卫' },
      { id: 4, target: 2, day: 2, result: '查杀' }, { id: 1, target: 5, day: 1, result: '查杀' }],
    nights: [
      { day: 1, pack, plots: [plot('第一轮'),plot('第二轮')], knives: { 1: {target: 8}, 2: {target: 5}, 3: {} },
        guard: 8, poison: 10, check: { result: '偷藏' } },
      { day: 2, pack, plots: [plot('本夜'), { 1: { text: '偷藏' } }], knives: { 1: {target: 8} } }
    ],
    observer: { identities: roles, quote: '偷藏' }, ballots: [{ votes: ['偷藏'] }], pending: '偷藏',
    decisions: [{ id: 8, day: 1, kind: 'vote', choice: { action: '投', target: 4, secret: '偷藏' } }],
    private_monologue: Object.fromEntries(ids(10).map(id => [id, [{ day: 1, kind: 'vote', text: '私记<' + id + '>', note: '偷藏' }]]))
  }
}
const context = (s, id, kind) => buildSeatContext(s, id, { kind, id: '本局-28', choices: [{action:'偷藏'}] })

test('六种身份物理隔离，只有本席私记，夜间全桌共用公开轨', () => {
  const s = game()
  const pub = context(s, 1, 'plot').public
  for (const id of s.alive) {
    const ctx = context(s, id, 'speak')
    assert.deepEqual(Object.keys(ctx), ['public','private','turn'])
    const raw = JSON.stringify(ctx)
    assert.doesNotMatch(raw, /偷藏|identities|observer|pending/)
    assert.deepEqual(raw.match(/私记<\d+>/g), ['私记<' + id + '>'])
    assert.equal(ctx.private.role, s.roles[id])
    assert.equal(ctx.private.decisions.length, id === 8 ? 1 : 0)
    assert.equal('checks' in ctx.private, id === 4)
    assert.equal('potions' in ctx.private, id === 5)
    assert.equal('previousGuard' in ctx.private, id === 7)
    assert.equal('nights' in ctx.private, id <= 3)
    assert.ok(!('knife' in ctx.private))
    assert.deepEqual(ctx.public.history.at(-1).line, s.history.at(-1).line)
    assert.match(ctx.public.history[0].line, /3号说自己是预言家.*七号/)
    assert.equal(ctx.public.history[0].line, s.history[0].line)
    assert.ok(!('excerpt' in ctx.public.history[0]))
    assert.deepEqual(ctx.public.history[1].gone, [10])
    assert.equal(ctx.public.config.goal, '屠边')
    assert.equal(ctx.public.seats.at(-1).alive, false)
  }
  for (const [id, kind] of [[2,'knife'],[4,'check'],[7,'guard'],[5,'medicine']]) {
    assert.deepEqual(context(s, id, kind).public, pub)
  }
  assert.deepEqual(context(s, 4, 'check').private.checks, [
    { day: 1, target: 7, result: '好人' }, { day: 2, target: 2, result: '狼人' }
  ])
  assert.doesNotMatch(JSON.stringify(context(s, 4, 'check').private), /守卫|刀口|knife/)
  assert.doesNotMatch(JSON.stringify(context(s, 7, 'guard').private), /knife|check|poison|守中|成功/)
  assert.deepEqual(context(s, 8, 'medicine').turn.choices, [])
  assert.throws(() => compilePrompts(context(s, 8, 'medicine')), /无行动资格/)
})

test('狼队只看队序连续定案的前序原话，刀票须齐交，离场后不获新夜情报', () => {
  const s = game()
  s.alive = s.alive.filter(x => x !== 3)
  const wolf = context(s, 1, 'knife').private
  assert.deepEqual(wolf.teammates, [{ id: 2, alive: true }, { id: 3, alive: false }])
  assert.deepEqual(wolf.queue, [1,2])
  assert.equal(wolf.nights[0].plots.length, 2)
  assert.deepEqual(wolf.nights[0].votes, [{ id: 2, target: 5 }, { id: 1, target: 8 }, { id: 3, target: 0 }])
  assert.equal(wolf.nights[0].knife, 5)
  assert.equal(wolf.nights[1].plots.length, 1)
  assert.ok(!('votes' in wolf.nights[1]))
  assert.doesNotMatch(JSON.stringify(wolf), /guard|check|heal|poison|偷藏/)
  s.nights[1].pack = [2,1]
  assert.equal(context(s, 3, 'transfer').private.nights.length, 1)
})

test('当轮接话不跨过缺席、不含同伴私记，加时交明初票和并列目标，重投齐备才结算', () => {
  const s = game(), night = s.nights[1]
  const visible = id => context(s, id, 'plot').private.nights.at(-1)
  const second = night.plots[1]
  assert.equal(visible(3).plots.length, 1)
  delete second[1]
  second[2] = { action: '发言', text: '刚说完', monologue: '偷藏' }
  assert.deepEqual(visible(1).plots[1], [{ id: 2, text: '刚说完' }])
  assert.equal(visible(2).plots.length, 1)
  assert.doesNotMatch(JSON.stringify(context(s, 1, 'plot')), /偷藏|私记<2>/)
  second[1] = second[3] = { action: '过' }
  night.firstKnives = { 1: {target: 8}, 2: {target: 5} }
  assert.ok(!visible(1).firstVotes)
  night.firstKnives[3] = { action: '弃票' }
  s.round = 3
  night.plots.push({ 2: { text: '最后一次', note: '偷藏' } })
  const extra = context(s, 1, 'plot')
  assert.equal(extra.turn.round, 3)
  assert.deepEqual(visible(1).firstVotes, [{ id: 2, target: 5 }, { id: 1, target: 8 }, { id: 3, target: 0 }])
  assert.deepEqual(visible(1).tiedTargets, [5,8])
  assert.deepEqual(visible(1).plots[2], [{ id: 2, text: '最后一次' }])
  assert.match(compilePrompts(extra).systemPrompt, /初票.*并列.*说服.*重投一次/)
  assert.doesNotMatch(JSON.stringify(context(s, 8, 'speak')), /刚说完|最后一次|firstVotes|tiedTargets/)
  night.plots[2][1] = night.plots[2][3] = { action: '过' }
  assert.ok(!visible(1).votes && !visible(1).knife)
  night.knives[2] = night.knives[3] = { target: 8 }
  assert.equal(visible(2).knife, 8)
  assert.equal(visible(2).votes.length, 3)
})

test('守卫空守清禁，女巫不可自救仍见刀、无解药时连空刀也不见', () => {
  const s = game()
  for (const self of SELF) {
    s.config.self = self
    const c = context(s, 5, 'medicine')
    assert.equal(c.private.knife, 5)
    assert.equal(c.turn.choices.some(a => a.action === '救'), self === '全程')
    assert.equal(compilePrompts(c).systemPrompt.includes('全程自救'), self === '全程')
    assert.ok(!c.turn.choices.some(a => a.action === '毒' && a.target === 5))
  }
  s.knife = undefined
  assert.equal(context(s, 5, 'medicine').private.knife, '空刀')
  s.heal = false
  const blind = context(s, 5, 'medicine')
  assert.doesNotMatch(compilePrompts(blind).systemPrompt, /全程自救|把解药留/)
  s.knife = 4
  assert.deepEqual(context(s, 5, 'medicine'), blind)
  assert.doesNotMatch(JSON.stringify(blind), /knife|空刀|guard|previousGuard/)
  s.poison = false
  assert.deepEqual(context(s, 5, 'medicine').turn.choices, [])
  assert.ok(!context(s, 7, 'guard').turn.choices.some(c => c.target === 8))
  s.guard = undefined
  assert.ok(context(s, 7, 'guard').turn.choices.some(c => c.target === 8))
})

test('猎人只在本批刀死或放逐获得枪权，枪下目标与失权原因不外传', () => {
  const s = game()
  s.alive = s.alive.filter(i => i !== 6 && i !== 8)
  for (const night of [{knife:6,poison:8}, {knife:6,poison:6}, {knife:6,guard:6,save:6}]) {
    s.batch = { phase: 'dawn', deaths: dawn(ids(9), night) }
    const c = context(s, 6, 'shot')
    assert.equal(!!c.private.canShoot, night.poison === 8)
    assert.equal(c.turn.choices.length, night.poison === 8 ? 1 + s.alive.length : 0)
    assert.ok(!c.turn.choices.some(a => a.target === 8))
    assert.doesNotMatch(JSON.stringify(c), /毒死|奶穿死|刀死/)
    assert.deepEqual(context(s, 6, 'last').turn.choices, [])
  }
  s.batch = { phase: 'exile', deaths: [{ id: 6, cause: '放逐' }] }
  assert.equal(context(s, 6, 'last').private.canShoot, true)
  s.batch.shotResolved = true
  assert.deepEqual(context(s, 6, 'shot').turn.choices, [])
  s.history.push({ day: 2, title: '第 2 天 · 猎人', line: '6号开枪，8号出局。', gone: [8], shot: [6,8] })
  assert.deepEqual(context(s, 1, 'speak').public.history.at(-1).shot, [6,8])
})

test('全历史明票重算，区分弃票、无权、警长权重、改票和弃转投', () => {
  const s = game()
  const ballot = (kind, answers) => {
    const b = tally(kind, [1,2,3,4,5], answers, 3)
    b.totals = { 1: 999 }
    b.votes[0].secret = '偷藏'
    s.history.push({ day: 1, title: '亮票', line: '已揭晓。', ballot: b })
  }
  ballot('elect', {3:{target:1},4:{},5:{target:2}})
  ballot('vote', {1:{target:2},2:{target:1},3:{},4:{target:1},5:{target:2}})
  ballot('revote', {3:{target:1},4:{},5:{target:2}})
  const { ballots } = context(s, 5, 'speak').public
  assert.deepEqual(ballots[0].excluded, [1,2])
  assert.equal(ballots[0].votes[0].weight, 1)
  assert.deepEqual(ballots[1].totals, {1:2,2:2})
  assert.deepEqual(ballots[2].totals, {1:1.5,2:1})
  assert.deepEqual(ballots[2].changes, [{id:3,target:1,weight:1.5},{id:4,target:0,weight:0}])
  assert.doesNotMatch(JSON.stringify(ballots), /偷藏|999/)
  assert.deepEqual(context(s, 1, 'revote').turn.choices, [])
  s.day = 1
  assert.deepEqual(context(s, 1, 'elect').turn.choices, [])
})

const fallback = {
  plot: '过', knife: '弃票', guard: '空守', check: '不验', medicine: '不用药', last: '过',
  shot: '放弃本枪', run: '不参选', campaign: '过', stay: '退水', elect: '弃票', transfer: '撕徽',
  speak: '过', invite: '不邀约', focus: '过', vote: '弃票', pk: '过', revote: '弃票'
}
function forKind(kind) {
  const s = game()
  s.day = 1
  s.batch = { phase: 'exile', deaths: [{id:6, cause:'放逐'}] }
  s.alive = s.alive.filter(i => i !== 6)
  s.badge = 6
  const id = { plot:1, knife:1, guard:7, check:4, medicine:5, last:6, shot:6, campaign:1, stay:1,
    transfer:6, pk:2 }[kind] || 8
  const ctx = context(s, id, kind)
  assert.deepEqual(ctx.turn.choices, choices(kind, id, s))
  return ctx
}

for (const kind of Object.keys(ACTIONS)) {
  test(kind + ' 同回合两次私下退回，第三次非法唯一兜底，主动首项立即有效', async () => {
    const ctx = forKind(kind)
    const { turn } = ctx
    const pass = { action: fallback[kind] }
    assert.deepEqual(turn.choices[0], pass)
    assert.equal(turn.audience, ['plot','knife'].includes(kind) ? '仅狼队' : isSpeech(kind) ? '全场' : '仅裁判')
    const { jsonSchema, userPrompt } = compilePrompts(ctx)
    assert.equal(jsonSchema.additionalProperties, false)
    assert.deepEqual(jsonSchema.required, ['choice','monologue','tags','voice_emotion'])
    const variants = jsonSchema.properties.choice.anyOf
    for (const v of variants) {
      assert.equal(v.additionalProperties, false)
      const [action] = v.properties.action.enum
      if (v.properties.target) assert.deepEqual(v.properties.target.enum,
        turn.choices.filter(c => c.action === action).map(c => c.target))
      if (action === '发言') assert.deepEqual(v.required, ['action','text'])
    }
    assert.doesNotMatch(userPrompt, /偷藏/)
    const locked = qualityGate(turn, { choice: pass })
    assert.deepEqual(locked.choice, pass)
    assert.ok(!locked.error && !locked.fallback && !locked.rewrite)
    const prompts = []
    const result = await decide(ctx, async (id, prompt) => {
      assert.equal(id, turn.seat)
      prompts.push(prompt)
      return { data: [{}, { choice: { ...pass, target: 9 } }, { choice: [{action:'过'}] }][prompts.length - 1] }
    })
    assert.deepEqual(result, { choice: pass, fallback: true })
    assert.equal(prompts.length, 3)
    for (const i of [1,2]) {
      assert.ok(prompts[i].userPrompt.startsWith(userPrompt))
      assert.match(prompts[i].userPrompt, new RegExp('第' + i + '次提交非法'))
      assert.deepEqual(prompts[i].jsonSchema, jsonSchema)
    }
  })
}

test('解析带围栏的正文和转义括号，不代猜、不截断、不代选多个动作', async () => {
  const { turn } = forKind('medicine')
  const raw = '~~~json\n{"choice":{"action":"毒","target":3}}\n~~~'
  assert.deepEqual(qualityGate(turn, raw).choice, {action:'毒', target:3})
  for (const value of ['3',' 3 ','3号','3.0','三','',null,[3],true,{},99]) {
    assert.equal(qualityGate(turn, { choice: {action:'毒',target:value} }).attempts, 1)
  }
  const two = '{"choice":{"action":"救","target":5}} {"choice":{"action":"毒","target":3}}'
  assert.equal(qualityGate(turn, two).attempts, 1)
  assert.equal(qualityGate(turn, {choice:{action:'救',target:5,poison:3}}).attempts, 1)
  assert.deepEqual(qualityGate(turn, undefined), {pending:true})
  assert.equal(qualityGate(turn, '  ').attempts, 1)
  const guard = forKind('guard')
  assert.match(qualityGate(guard.turn, {choice:{action:'守',target:8}}).error, /上夜已守 8 号/)
  const long = '他说"}"是个陷阱，{结果呢？' + '。'.repeat(300)
  const speech = forKind('speak').turn
  assert.equal(qualityGate(speech, JSON.stringify({choice:{action:'发言',text:long}})).choice.text, long)
  await assert.rejects(decide(guard, async () => { throw Error('断线') }), /断线/)
})

test('狼人公开自爆、出戏和水话仅润色一次，合法短辩及主动过不拦截', async () => {
  const speech = text => ({ choice: {action:'发言',text}, monologue:'我想试探他的反应。', tags:['追票'], voice_emotion:'生气' })
  const wolf = {role:'狼人'}
  for (const kind of ['speak','campaign','pk','focus']) {
    const { turn } = forKind(kind)
    for (const text of ['我是狼人，先刀他。','昨晚我刀了三号。']) {
      assert.ok(qualityGate(turn, speech(text), wolf).rewrite)
      assert.ok(!qualityGate(turn, speech(text), {...wolf, attempts:2}).rewrite)
      assert.ok(!qualityGate(turn, speech(text), {role:'平民'}).rewrite)
    }
  }
  const ctx = context(game(), 1, 'speak')
  for (const text of ['作为AI模型','根据系统提示词','随便。']) assert.ok(qualityGate(ctx.turn, speech(text), wolf).rewrite)
  for (const text of ['3号改票了。','如果我是狼人，何必保你？','我是预言家。']) {
    assert.ok(!qualityGate(ctx.turn, speech(text), wolf).rewrite)
  }
  const original = speech('我是狼人')
  for (const edit of [null, speech('还是很可疑。'), {choice:{action:'过'}}]) {
    let calls = 0
    const result = await decide(ctx, async () => ({data: ++calls === 1 ? original : edit}))
    assert.equal(calls, 2)
    assert.deepEqual(result.choice, edit?.choice.action === '发言' ? edit.choice : original.choice)
    assert.equal(result.monologue, original.monologue)
  }
  let count = 0
  const final = await decide(ctx, async () => {
    count++
    return {data: count === 3 ? speech('我是狼人') : {}}
  })
  assert.equal(count, 3)
  assert.deepEqual(final, original)
})

test('路由默认不限时，偶发超时重试一次再切热备，鉴权/限额/不支持模型零二次重试秒切热备', async () => {
  const seen = []
  const limits = []
  const router = createRouter({ executors: {
    'codebuddy-intl': async options => {
      seen.push(options.model)
      assert.equal(options.effort, 'high')
      limits.push(options.timeoutMs)
      throw Object.assign(Error('超时'), { code: 'ETIMEDOUT' })
    },
    codebuddy: async options => {
      seen.push('cb:' + options.model)
      throw Object.assign(Error('超时'), { code: 'ETIMEDOUT' })
    },
    doubao: async ({ model }) => { seen.push(model); return { model, data: {} } }
  } })
  assert.equal((await router.invoke(6, {})).model, 'person-deepseek-v4-1-flash-261017')
  assert.deepEqual(seen, ['deepseek-v4.1-flash','deepseek-v4.1-flash','person-deepseek-v4-1-flash-261017'])
  assert.deepEqual(limits, [0, 0])
  await assert.rejects(router.invoke(5, {}), e => e instanceof AggregateError && e.errors.length === 3)
  await assert.rejects(router.invoke(13, {}), RangeError)

  for (const code of ['AUTH', 'LIMIT', 'UNSUPPORTED', 'ARGS']) {
    const calls = []
    const fast = createRouter({ executors: {
      codebuddy: async ({ model }) => { calls.push('primary:' + model); throw Object.assign(Error(code), { code }) },
      doubao: async ({ model }) => { calls.push('backup:' + model); return { model, data: { ok: true } } }
    } })
    const res = await fast.invoke(7, {})
    assert.equal(res.model, 'person-kimi-k3-2-flash')
    assert.deepEqual(calls, ['primary:kimi-k3.2-flash', 'backup:person-kimi-k3-2-flash'])
  }
})

test('九席 GPT 与扩展 Gemini Hydrogen 按名路由，显式档位优先，同路限额不重试', async t => {
  const names = ['GPT-6.3 Astra','GPT-6.2 Astra','GPT-6.2 Sol','GPT-6.1 Terra','GPT-6.1 Sol',
    'GPT-6 Astra','GPT-6 Sol','GPT-6 Luna','GPT-5.6 Luna']
  assert.deepEqual(MODELS.slice(12, 21), names)
  assert.equal(MODELS[21], 'Gemini Hydrogen')
  const lockDir = join(await temp(t), 'lock')
  const router = createRouter({ lockDir, executors: {
    codex: async ({ model, effort }) => ({ data: { model, effort } }),
    agy: async ({ model, effort }) => ({ data: { model, effort } })
  } })
  for (const seatRoute of names) {
    const model = seatRoute.toLowerCase().replace(' ', '-')
    const effort = /Terra|Luna/.test(seatRoute) ? 'max' : 'xhigh'
    const { primary, backup } = roster.extraModels[seatRoute]
    assert.deepEqual(primary, { provider: 'codex', model, effort })
    assert.deepEqual(backup, primary)
    assert.deepEqual((await router.invoke(2, { seatRoute })).data, { model, effort })
  }
  assert.deepEqual((await router.invoke(2, { seatRoute: 'Gemini Hydrogen' })).data,
    { model: 'gemini-4-hydrogen-high', effort: 'high' })
  const seatRoute = names[3]
  assert.equal((await router.invoke(1, { seatRoute, effort: 'low' })).data.effort, 'low')
  assert.equal((await router.invoke(1, { effort: null })).data.effort, 'high')
  const limited = Object.assign(Error('全池已空'), { code: 'LIMIT' })
  const run = t.mock.fn(async () => { throw limited })
  const blocked = createRouter({ lockDir, executors: { codex: run } })
  await assert.rejects(blocked.invoke(2, { seatRoute }), error => error === limited)
  assert.equal(run.mock.callCount(), 1)
})

test('非 Codex 默认四路并发，保留任务顺序', async () => {
  let active = 0, peak = 0
  const results = await runBatch(ids(10).map(i => async () => {
    peak = Math.max(++active, peak)
    await wait(11 - i)
    active--
    return i
  }))
  assert.equal(peak, 4)
  assert.deepEqual(results, ids(10))
  await assert.rejects(runBatch([], 0), RangeError)
})

test('命令行默认、零和非有限时限均不设强杀定时器，正数仍会超时', async t => {
  const timer = t.mock.method(globalThis, 'setTimeout')
  for (const timeoutMs of [undefined, 0, -1, Infinity, NaN]) {
    assert.equal(await execute(process.execPath, ['-e', 'process.stdout.write("完成")'], { timeoutMs }), '完成')
  }
  assert.equal(timer.mock.callCount(), 0)
  await assert.rejects(execute(process.execPath, ['-e', 'setTimeout(()=>{},10000)'], { timeoutMs: 20 }),
    { code: 'ETIMEDOUT' })
  assert.equal(timer.mock.calls[0].arguments[1], 20)
})

test('Codex 零时限等到外部锁释放，显式时限也覆盖进程内排队', async t => {
  const lockDir = join(await temp(t), 'lock')
  await mkdir(lockDir)
  const queued = withCodexLock(() => '已获取', { lockDir, timeoutMs: 0 })
  const expired = t.mock.fn()
  await assert.rejects(withCodexLock(expired, { lockDir, timeoutMs: 20 }), /等待整机 Codex 锁超时/)
  await rm(lockDir, { recursive: true })
  assert.equal(await queued, '已获取')
  await withCodexLock(() => {}, { lockDir })
  assert.equal(expired.mock.callCount(), 0)
  await assert.rejects(access(lockDir))
})

test('Codex 进程内排队，原子目录锁独占，外部持锁时热备且不碰原锁', async t => {
  const lockDir = join(await temp(t), 'lock')
  let active = 0, peak = 0
  const router = createRouter({ lockDir, executors: {
    codex: async () => {
      peak = Math.max(++active, peak)
      assert.equal(await readFile(join(lockDir, 'pid'), 'utf8'), String(process.pid))
      await wait(10)
      active--
      return { data: 1 }
    },
    agy: async () => ({ data: 2 })
  } })
  assert.deepEqual(await runBatch(ids(5).map(() => async () => (await router.invoke(1, {})).data)), [1,1,1,1,1])
  assert.equal(peak, 1)
  await assert.rejects(access(lockDir))
  await mkdir(lockDir)
  await writeFile(join(lockDir, 'pid'), '外层持有')
  assert.equal((await router.invoke(1, { timeoutMs: 12 })).data, 2)
  assert.equal(await readFile(join(lockDir, 'pid'), 'utf8'), '外层持有')
  await rm(lockDir, { recursive: true })
  await assert.rejects(withCodexLock(async () => { throw Error('执行失败') }, {lockDir}), /执行失败/)
  await assert.rejects(access(lockDir))
})

test('通宵模式整轮持锁，跳过禁用、冷却、全局与耗尽槽，按余额换槽直至成功或全池限额', async t => {
  const dir = await realpath(await temp(t))
  const lockDir = join(dir, 'lock'), log = join(dir, 'log'), cli = join(dir, 'pool.cjs')
  for (const name of ['A','B','C','拒绝','.codex','排除','冷却','禁用','受限','无周余量','无时余量']) await mkdir(join(dir, name))
  await symlink(join(dir, '.codex'), join(dir, 'alias'))
  for (const [key, value] of Object.entries({ HOME: dir, WEREWOLF_CODEX_DRAIN_ALL: '1',
    CODEX_POOL_PYTHON: process.execPath, CODEX_POOL_SCRIPT: cli, CODEX_BIN: cli })) env(t, key, value)
  await writeFile(cli, `#!/usr/bin/env node
const fs = require('node:fs'), { join, basename } = require('node:path')
const args = process.argv.slice(2), cmd = args.join(' ')
const lock = fs.statSync(join(__dirname, 'lock', 'pid'), { bigint:true }).birthtimeNs
const log = line => fs.appendFileSync(join(__dirname, 'log'), lock+' '+line+'\\n')
const slot = (label, hourly_remaining=99, weekly_remaining=2, ordinary_usage_allowed=true) => ({
  label, codex_home:join(__dirname, label), eligible:label!=='拒绝', quota:{ hourly_remaining, weekly_remaining, ordinary_usage_allowed }
})
if (args[0] === 'exec') {
  const label = basename(process.env.CODEX_HOME)
  log('调用 '+label)
  if (label !== 'B' || fs.existsSync(join(__dirname,'耗尽'))) { console.error('429 usage limit'); process.exit(1) }
  fs.writeFileSync(args[args.indexOf('-o')+1], JSON.stringify({label}))
} else {
  log(cmd)
  if (cmd === 'select --min-hourly 1 --json') {
    if (fs.existsSync(join(__dirname,'A.lock'))) process.exit(42)
    console.log(JSON.stringify({selected:{...slot('A',50,20),eligible:true}}))
  } else if (cmd === 'status --json') {
    console.log(JSON.stringify({slots:[
      slot('A'), slot('拒绝'), slot('alias'), slot('目录已删除'), {...slot('相对'),codex_home:'./B'}, {...slot('排除'),excluded:true},
      {...slot('冷却'),cooldown_until_cst:'明天'}, {...slot('禁用'),ineligible_reason:'真实账号被黑名单拦截'},
      slot('受限',99,2,false), slot('无周余量',99,0), slot('无时余量',0), slot('C',10), slot('B',75)
    ]}))
  } else if (args[0] === 'mark-limited') fs.writeFileSync(join(__dirname, args[1]+'.lock'),'')
  else process.exit(1)
}
`, { mode: 0o700 })
  const options = { lockDir, model: 'gpt-6-astra', jsonSchema: { type: 'object' } }
  const trace = async () => {
    await assert.rejects(access(lockDir))
    const lines = (await readFile(log, 'utf8')).trim().split('\n')
    assert.equal(new Set(lines.map(line => line.split(' ')[0])).size, 1)
    return lines.map(line => line.slice(line.indexOf(' ') + 1))
  }
  const select = 'select --min-hourly 1 --json'
  const first = [select, '调用 A', 'mark-limited A --json', select, 'status --json', '调用 B']
  assert.deepEqual((await codex(options)).data, { label: 'B' })
  assert.deepEqual(await trace(), first)
  await rm(log)
  await rm(join(dir, 'A.lock'))
  await writeFile(join(dir, '耗尽'), '')
  await assert.rejects(codex(options), { code: 'LIMIT', message: /全部 Codex 隔离槽位/ })
  assert.deepEqual(await trace(), [...first, 'mark-limited B --json', select, 'status --json',
    '调用 C', 'mark-limited C --json', select, 'status --json'])
})

test('四路适配器实际创建子进程，核对参数、长标准输入、账号隔离、限额冷却和清理', async t => {
  env(t, 'WEREWOLF_CODEX_DRAIN_ALL', null)
  const dir = await temp(t)
  const cli = join(dir, 'cli.cjs')
  const pool = join(dir, 'pool.py')
  const lockDir = join(dir, 'lock')
  const home = join(dir, 'slot')
  const intlHome = join(dir, 'intl-home')
  await mkdir(home)
  await mkdir(intlHome)
  env(t, 'CODEX_LOCK_DIR', lockDir)
  env(t, 'CODEX_POOL_SCRIPT', pool)
  env(t, 'CODEX_POOL_PYTHON', 'python3')
  env(t, 'CODEBUDDY_INTL_HOME', intlHome)
  env(t, 'WEREWOLF_AGY_COOLDOWN_MS', '0')
  env(t, 'WEREWOLF_CODEBUDDY_COOLDOWN_MS', '0')
  env(t, 'WEREWOLF_CODEBUDDY_INTL_COOLDOWN_MS', '0')
  env(t, 'WEREWOLF_DOUBAO_COOLDOWN_MS', '0')
  for (const name of ['CODEX','AGY','CODEBUDDY','CODEBUDDY_INTL','DOUBAO']) env(t, name + '_BIN', cli)
  for (const key of ['ADMIN_TOKEN','ADMIN_BOOTSTRAP_TOKEN','WEREWOLF_TTS_TOKEN','HF_TOKEN','OTHER_API_KEY']) env(t,key,'不可传递')
  await writeFile(pool, `
import sys,os,json
assert os.path.exists(os.path.join(os.path.dirname(__file__),'lock','pid'))
if sys.argv[1:] == ['select','--json']:
    print(json.dumps(dict(selected=dict(label='A',codex_home=os.path.join(os.path.dirname(__file__),'slot')))))
elif sys.argv[1:] == ['mark-limited','A','--json']:
    open(os.path.join(os.path.dirname(__file__),'cooldown'),'w').close()
else:
    print("unrecognized arguments",file=sys.stderr)
    sys.exit(2)
`)
  await writeFile(cli, `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
const get = key => args[args.indexOf(key) + 1]
const input = fs.readFileSync(0,'utf8')
for (const key of ['ADMIN_TOKEN','ADMIN_BOOTSTRAP_TOKEN','WEREWOLF_TTS_TOKEN','HF_TOKEN','OTHER_API_KEY']) {
  if (process.env[key]) throw Error('越权环境变量')
}
const data = { args, input, home:process.env.CODEX_HOME, userHome:process.env.HOME, cbEnv:process.env.CODEBUDDY_INTERNET_ENVIRONMENT, cbKey:process.env.CODEBUDDY_API_KEY, noUpdate:process.env.DOUBAO_CLI_NO_UPDATE_CHECK }
const model = get('--model')
if (args.includes('exec')) {
  if (get('-m') === 'limit') { console.error('429 usage limit'); process.exit(1) }
  if (get('-m') === 'limit-event') { console.log('{"type":"error","message":"usage limit"}'); process.exit(0) }
  data.schema = JSON.parse(fs.readFileSync(get('--output-schema')))
  fs.writeFileSync(get('-o'),JSON.stringify(data))
  console.log('{"type":"finished"}')
} else if (model === 'hang') setTimeout(() => {}, 10000)
else if (model === 'agy') {
  data.schema = JSON.parse(fs.readFileSync(get('--json-schema')))
  console.log(JSON.stringify({event:'init',init:{model}}))
  console.log(JSON.stringify({event:'step_update',step_update:{state:'DONE'}}))
  console.log(JSON.stringify({event:'result',result:{status:'SUCCESS',structured_output:data,response:JSON.stringify(data)}}))
} else if (model === 'codebuddy' || model === 'codebuddy-intl') console.log(JSON.stringify([{type:'message',role:'user'},{type:'reasoning'},{type:'function_call'},{type:'function_call_result'},{type:'result',structured_output:data,result:''}]))
else {
  console.log('[cli-chat] 日志 {忽略}')
  console.log('{"type":"事件"}')
  console.log(JSON.stringify({result:JSON.stringify(data)}))
}
`, { mode: 0o700 })
  const jsonSchema = {type:'object'}
  const options = { systemPrompt:'系统', userPrompt:'本席', jsonSchema, timeoutMs:10000 }
  const a = await agy({...options, model:'agy', timeoutMs:9001})
  assert.equal(a.provider, 'agy')
  assert.deepEqual(a.data.args.slice(0,8), ['--model','agy','--effort','high','--input-format','stream-json','--output-format','stream-json'])
  assert.deepEqual(JSON.parse(a.data.input), {event:'user',message:{content:'系统\n\n本席'}})
  assert.deepEqual(a.data.schema, jsonSchema)
  assert.deepEqual(a.data.args.slice(-2), ['--print-timeout','10s'])
  const defaults = await agy({model:'agy', jsonSchema})
  assert.deepEqual(defaults.data.args.slice(-2), ['--print-timeout','0s'])
  await assert.rejects(access(a.data.args[a.data.args.indexOf('--json-schema')+1]))
  const long = '甲'.repeat(50000)
  const large = await agy({...options, model:'agy', userPrompt:long, timeoutMs:0})
  assert.deepEqual(large.data.args.slice(-2), ['--print-timeout','0s'])
  await assert.rejects(agy({...options, model:'hang', timeoutMs:20}), {code:'ETIMEDOUT'})
  assert.deepEqual(JSON.parse(large.data.input), {event:'user',message:{content:'系统\n\n' + long}})
  const b = await codebuddy({...options, model:'codebuddy'})
  assert.equal(b.data.input,'本席')
  assert.equal(b.data.cbEnv, 'internal')
  assert.deepEqual(b.data.args, ['-p','--model','codebuddy','--effort','high','--tools','StructuredOutput','--max-turns','5',
    '--no-session-persistence','--output-format','json','--json-schema',JSON.stringify(jsonSchema),'--system-prompt','系统'])
  env(t, 'WEREWOLF_CODEBUDDY_USE_API_KEY', '1')
  env(t, 'CODEBUDDY_API_KEY', 'secret-cn-key')
  env(t, 'CODEBUDDY_INTERNET_ENVIRONMENT', 'internal')
  const bi = await codebuddyIntl({...options, model:'codebuddy-intl'})
  assert.equal(bi.provider, 'codebuddy-intl')
  assert.equal(bi.data.userHome, intlHome)
  assert.equal(bi.data.cbEnv, undefined)
  assert.equal(bi.data.cbKey, undefined)
  const d = await doubao({...options, model:'doubao'})
  assert.equal(d.data.noUpdate, '1')
  assert.ok(d.data.input.includes('系统\n\n本席') && d.data.input.includes(JSON.stringify(jsonSchema)))
  assert.deepEqual(d.data.args.slice(-2),['-p','-'])
  const c = await codex({...options, model:'codex', timeoutMs:0})
  assert.equal(c.data.input,'系统\n\n本席')
  assert.equal(c.data.home, await realpath(home))
  assert.deepEqual(c.data.schema, jsonSchema)
  const args = c.data.args
  assert.deepEqual(args.slice(0,-5), ['exec','-m','codex','--effort','high','--ignore-user-config','--disable','multi_agent',
    '--disable','multi_agent_v2','--strict-config','--no-subagents','--skip-git-repo-check','-s','read-only',
    '--web-search','disabled','--output-schema'])
  assert.deepEqual(args.slice(-2),['--json','-'])
  await assert.rejects(access(args.at(-3)))
  await assert.rejects(codex({...options, model:'limit'}), {code:'LIMIT'})
  await access(join(dir, 'cooldown'))
  await rm(join(dir, 'cooldown'))
  await assert.rejects(codex({...options, model:'limit-event'}), {code:'LIMIT'})
  await access(join(dir, 'cooldown'))
  await assert.rejects(access(lockDir))
  await assert.rejects(doubao({...options, model:'hang', timeoutMs:100}), {code:'ETIMEDOUT'})
})

test('分句保持数字原文，去除标记，14种标签只交模型，长段无碎尾', () => {
  execFileSync('python3', ['-B', '-c', `
from server.tts_daemon import clean, spoken, split_text, TAGS
assert spoken('1号、12号、1.5票、1v1') == '一号、十二号、一点五票、一对一'
assert clean('# **1号** 和 \`12号\`[Unknown]') == '1号 和 12号'
for tag in TAGS:
    assert split_text(tag+'你好。') == [(tag+'你好。','你好。')]
for size in [25,30,40,50,65,66,70,85,120,201,240]:
    parts=split_text('字'*size)
    assert all(min(size,33)<=len(c)<=65 for _,c in parts)
    if size<=65: assert len(parts)==1
    if size>=85: assert all(38<=len(c)<=60 for _,c in parts)
    assert ''.join(c for _,c in parts)=='字'*size
assert split_text('过。') == [('过。','过。')]
a='我想请大家认真听一听这个问题，1号先解释一下，昨天投票前为什么突然把怀疑对象从2号换成了12号？'
b='这一轮对我来说很关键。今天我想让大家再对照一下发言顺序，尤其是警长手里的1.5票。'
parts=split_text('[Sigh]**'+a+'**[Uhm]'+b)
assert parts == [('[Sigh]'+spoken(a),a),('[Uhm]'+spoken(b),b)], parts
`])
})

test('用已知采样验证固定身份、静音裁切、拼接时钟、归一化和 PCM_16 实际读写', async t => {
  const dir = await temp(t)
  const path = join(dir, 'game', 'audio', '1-1.wav')
  await mkdir(join(dir, 'game', 'audio'), {recursive:true})
  const python = process.env.WEREWOLF_TTS_PYTHON || process.env.TTS_PYTHON || '../tts-voice-test/.venv/bin/python'
  execFileSync(python, ['-B','-c',`
import sys,os,numpy as np,soundfile as sf
os.environ['WEREWOLF_REPLAY_ROOT']=sys.argv[2]
from types import SimpleNamespace
from server.tts_daemon import synthesize, RATE
voices=[]
class TestModel:
    model_type='bailingmm'
    def generate(self, *, voice, text, **kwargs):
        voices.append(voice)
        if '_' in voice: raise ValueError('该组合不可用')
        signal=np.pad(np.tile([.2,-.2],4410),(5000,6000))+.005
        yield SimpleNamespace(audio=signal, sample_rate=RATE)
def run(voice,emotion,**options):
    return synthesize(TestModel(),text='测'*90,voice=voice,emotion=emotion,gameId='game',file='1-1.wav',**options)
r=run('灵阅川','生气')
assert voices==['灵阅川']*4,voices
x,sr=sf.read(sys.argv[1])
assert sr==RATE and sf.info(sys.argv[1]).subtype=='PCM_16'
length=8820+2*round(.060*RATE)
gap=round(.22*RATE)
assert len(x)==2*length+gap and not x[length:length+gap].any()
assert abs(20*np.log10(abs(x).max())+1.5)<.01
assert r['duration']==len(x)/RATE and [p[0] for p in r['cues']]==[0,(length+gap)/RATE]
assert abs(r['genSec']/r['duration']-r['rtf'])<1e-10
assert run('灵阅川','惊讶',pauseMs=0)['cues'][1][0]==length/RATE
assert voices[-2:]==['灵阅川','灵阅川']
run('无效音色','自造情绪')
assert voices[-2:]==['灵决冥','灵决冥']
from collections import OrderedDict
cache=OrderedDict()
parts=[dict(text='过。',voice=v) for v in ('灵阅川','灵妙音')]
for n in (1,2):
    r=synthesize(TestModel(),segments=parts,gameId='game',file=f'd-{n}-0.wav',cache=cache)
    assert r['cues']==[[0,'过。'],[(length+gap)/RATE,'过。']]
assert voices[-2:]==['灵阅川','灵妙音'] and len(cache)==2
assert len(voices)==14,voices
assert run('灵阅川','中性',pauseMs=5000)['cues'][1][0]==(length+5*RATE)/RATE
for pause in (-1,5001):
    try: run('灵阅川','中性',pauseMs=pause)
    except ValueError: pass
    else: raise AssertionError(pause)
for n in (1,10,12):
    r=synthesize(TestModel(),gameId='game',file=f'p-{n}.wav',text='下次先核对投票。',voice='灵阅川')
    assert r['cues']==[[0,'下次先核对投票。']]
for file in ('p-0.wav','p-13.wav','p-01.wav','p-1.wav/../1-1.wav','d-p-1.wav'):
    try: synthesize(TestModel(),gameId='game',file=file,text='测试。',voice='灵阅川')
    except ValueError: pass
    else: raise AssertionError(file)
`,path,dir])
})

test('离线双架构按真实采样率载入锚点，Qwen 清除全部标签，Ming 保留原控制参数', async t => {
  const dir = await temp(t)
  await mkdir(join(dir, 'game', 'audio'), { recursive: true })
  const python = process.env.WEREWOLF_TTS_PYTHON || process.env.TTS_PYTHON || '../tts-voice-test/.venv/bin/python'
  execFileSync(python, ['-B', '-c', `
import os, sys, numpy as np, soundfile as sf
from collections import OrderedDict
from types import SimpleNamespace
from unittest.mock import patch
os.environ.pop('WEREWOLF_TTS_MODEL', None)
os.environ['WEREWOLF_REPLAY_ROOT']=sys.argv[1]
from server import tts_daemon as t
assert t.MODEL=='mlx-community/Qwen3-TTS-12Hz-1.7B-Base-8bit'
with patch('huggingface_hub.snapshot_download', return_value=sys.argv[1]) as download:
    t.offline_snapshot()
    assert download.call_args.kwargs['local_files_only']
    assert {'*/*.safetensors','*/*.json'}<=set(download.call_args.kwargs['allow_patterns'])
voice='灵阅川'
calls=[]
class Model:
    def __init__(self, kind, rate):
        self.model_type, self.sample_rate = kind, rate
    def generate(self, **kw):
        calls.append(kw)
        rate=self.sample_rate
        yield SimpleNamespace(sample_rate=rate, audio=np.pad(np.tile([.2,-.2],rate//2),(rate,rate)))
path=os.path.join(sys.argv[1],'game','audio','1-1.wav')
cache=OrderedDict()
tags=''.join(sorted(t.TAGS))
assert len(t.TAGS)==14
for kind, rate in [('qwen3_tts',24000),('bailingmm',44100)]:
    model=Model(kind,rate)
    anchor=np.tile(np.array([[.2,.1],[-.2,-.1]],dtype=np.float32),(22050,1))
    with patch('pathlib.Path.is_file',lambda p:p.name=='ref-1.wav'), patch('soundfile.read',return_value=(anchor,44100)):
        t.load_references(target_rate=rate)
    ref=t.REFERENCES[voice]
    assert len(ref['ref_audio'])==rate
    calls.clear()
    result=t.synthesize(model, gameId='game',file='1-1.wav',cache=cache,
        segments=[dict(text=tags+'1号过。',voice=voice),dict(text='[Sigh]好。',voice='灵妙音')])
    assert result['sampleRate']==rate and len(calls)==2
    if kind=='qwen3_tts':
        assert calls[0]==dict(text='一号过。',lang_code='chinese',**ref)
        assert calls[1]==dict(text='好。',lang_code='chinese')
    else:
        assert calls[0]==dict(text=tags+'一号过。',lang_code='zh',raw_text=True,trim_silence=False,**ref)
        assert calls[1]['text']=='[Sigh]好。' and calls[1]['voice']=='灵妙音'
    info=sf.info(path)
    assert info.samplerate==rate and info.channels==1 and info.subtype=='PCM_16'
    length=rate+2*round(rate*.06)
    assert info.frames==length*2+round(rate*.22)
    assert result['cues']==[[0,'1号过。'],[(length+round(rate*.22))/rate,'好。']]
    assert info.frames/rate==result['duration']
    assert t.adaptive_tempo(range(rate*2),8,voice,rate)==1
    assert t.adaptive_tempo(range(rate),8,voice,rate)<1
    staging='.voice-'+('a' if kind=='qwen3_tts' else 'b')*32
    os.mkdir(os.path.join(os.path.dirname(path),staging))
    t.synthesize(model,gameId='game',file='1-1.wav',text='过。',voice=voice,staging=staging)
    assert sf.info(os.path.join(os.path.dirname(path),staging,'1-1.wav')).samplerate==rate
    assert sf.info(path).frames==info.frames
    # 纯标点历史台词不触发模型静音报错，输出 0.4 秒合规停顿
    calls.clear()
    punct=t.synthesize(model,gameId='game',file='d-96-0.wav',segments=[dict(text=', ',voice=voice)])
    assert len(calls)==0 and punct['sampleRate']==rate and abs(punct['duration']-.4)<1e-6 and punct['cues']==[[0,',']]
    assert sf.info(os.path.join(os.path.dirname(path),'d-96-0.wav')).frames==round(rate*.4)
for staging in ('..','../other','.voice-abc'):
    try: t.synthesize(model,gameId='game',file='1-1.wav',text='过。',staging=staging)
    except ValueError: pass
    else: raise AssertionError(staging)
`, dir])
})

function mockTTS(t, reply) {
  return t.mock.method(http, 'request', (url, options, respond) => {
    const req = new EventEmitter()
    req.end = body => {
      const data = reply(url.pathname, body && JSON.parse(body))
      if (data === undefined) {
        options.signal.addEventListener('abort', () => req.emit('error', options.signal.reason), { once:true })
        return
      }
      respond(Object.assign(Readable.from([JSON.stringify(data)]), { statusCode: data ? 200 : 503 }))
    }
    return req
  })
}

test('语音时钟只接受 24、44.1 和 48 kHz，逐句校验起点和时长', async t => {
  env(t, 'WEREWOLF_TTS_DISABLED', '0')
  env(t, 'WEREWOLF_TTS_TOKEN', 'test')
  env(t, 'WEREWOLF_TTS_URL', 'http://127.0.0.1:12345')
  t.mock.method(console, 'warn', () => {})
  const client = createTTSClient()
  mockTTS(t, (_, data) => ({ ok:true, duration:1, cues:[[0,'甲'],[.5,'乙']], ...data }))
  for (const sampleRate of [24000,44100,48000]) {
    assert.equal((await client.synthesize({sampleRate})).ok, true)
    for (const invalid of [{duration:0},{duration:.5},{cues:[]},{cues:[[.1,'甲']]},{cues:[[0,'甲'],[0,'乙']]},
      {cues:[[0,'甲'],[.7,'乙'],[.6,'丙']]},{cues:[[0,' ']]},{sampleRate:22050},{sampleRate:'24000'}]) {
      assert.equal((await client.synthesize({sampleRate,...invalid})).fallback, true)
    }
  }
})

test('语音合成默认及零时限只听停局信号，显式时限和控制接口仍可中断', async t => {
  env(t, 'WEREWOLF_TTS_DISABLED', '0')
  env(t, 'WEREWOLF_TTS_TOKEN', 'test')
  env(t, 'WEREWOLF_TTS_URL', 'http://127.0.0.1:12345')
  env(t, 'WEREWOLF_TTS_TIMEOUT_MS', null)
  const client = createTTSClient()
  const timers = t.mock.method(AbortSignal, 'timeout')
  t.mock.method(console, 'warn', () => {})
  const audio = {ok:true,cues:[[0,'第一句']],duration:3,sampleRate:44100}
  const requests = mockTTS(t, (path, data) => path !== '/synthesize' ? {ok:true} : data.text ? audio : undefined)
  assert.deepEqual(await client.synthesize({text:'第一句'}), audio)
  assert.equal(requests.mock.calls[0].arguments[1].signal, undefined)
  assert.equal(requests.mock.calls[0].arguments[1].timeout, 0)
  process.env.WEREWOLF_TTS_TIMEOUT_MS = '0'
  const controller = new AbortController()
  const pending = client.synthesize({}, {signal:controller.signal})
  assert.equal(requests.mock.calls[1].arguments[1].signal, controller.signal)
  assert.equal(timers.mock.callCount(), 0)
  controller.abort()
  assert.deepEqual(await pending, {ok:false,fallback:true})
  process.env.WEREWOLF_TTS_TIMEOUT_MS = '10'
  const timed = client.synthesize({}, {signal:new AbortController().signal})
  await wait(20)
  assert.deepEqual(await timed, {ok:false,fallback:true})
  assert.equal(requests.mock.calls[2].arguments[1].signal.reason.name, 'TimeoutError')
  await client.health()
  await client.cancel('game')
  assert.deepEqual(timers.mock.calls.map(c => c.arguments[0]), [10, 3000, 3000])
})

test('语音禁用、复用实例、服务异常和子进程不可用时返回字幕降级', async t => {
  const fallback = {ok:false,fallback:true}
  t.mock.method(console, 'warn', () => {})
  env(t, 'WEREWOLF_TTS_DISABLED', '1')
  assert.deepEqual(await synthesize({}), fallback)
  env(t, 'WEREWOLF_TTS_DISABLED', '0')
  env(t, 'WEREWOLF_TTS_TOKEN', '外部实例密钥')
  env(t, 'WEREWOLF_TTS_URL', 'http://127.0.0.1:12345/')
  const fetcher = mockTTS(t, path => path === '/health' ? {ok:true, ready:true} : null)
  assert.equal((await health()).ready, true)
  assert.deepEqual(await synthesize({text:'测试'}), fallback)
  assert.equal(fetcher.mock.calls[0].arguments[1].headers['X-TTS-Token'], '外部实例密钥')
  assert.equal(fetcher.mock.calls[1].arguments[0].href, 'http://127.0.0.1:12345/synthesize')
  env(t, 'WEREWOLF_TTS_URL', null)
  env(t, 'WEREWOLF_TTS_PYTHON', join(await temp(t), 'missing'))
  assert.deepEqual(await health(), fallback)
  await stop()
})

test('不占用端口，在进程内请求两个语音接口，检查预热状态、排队与单工作线程', async t => {
  const dir = await temp(t)
  const python = process.env.WEREWOLF_TTS_PYTHON || process.env.TTS_PYTHON || '../tts-voice-test/.venv/bin/python'
  execFileSync(python, ['-B','-c',`
import asyncio,json,os,sys,threading,time
from types import SimpleNamespace
import numpy as np
from aiohttp.test_utils import make_mocked_request
from aiohttp import web
from server import tts_daemon as daemon
threads=[]
class Model:
    def generate(self,**kw):
        threads.append(threading.get_ident())
        time.sleep(.03)
        yield SimpleNamespace(sample_rate=44100,audio=np.tile([.1,-.1],4000))
def load():
    threads.append(threading.get_ident())
    return Model(),'测试设备'
daemon.load=load
os.environ["WEREWOLF_TTS_TOKEN"]="secret"
os.environ["WEREWOLF_REPLAY_ROOT"]=sys.argv[1]
for game in ("game", "other"):
    os.makedirs(os.path.join(sys.argv[1],game,"audio"))
async def main():
    assert os.environ['HF_HUB_OFFLINE']==os.environ['TRANSFORMERS_OFFLINE']=='1'
    with daemon.ThreadPoolExecutor(max_workers=1) as worker:
        app,warmup=daemon.create_app(worker)
        app.freeze()
        async def request(method,path,body=None,key='secret',status=200):
            req=make_mocked_request(method,path,headers={'Content-Type':'application/json','X-TTS-Token':key},app=app)
            req._read_bytes=json.dumps(body).encode()
            try:
                res=await app._handle(req)
            except web.HTTPException as error:
                res=error
            assert res.status==status,(res.status,res.text)
            if status == 200: return json.loads(res.text)
        async def health():
            return await request('GET','/health')
        for method,path in [('GET','/health'),('POST','/synthesize'),('POST','/cancel')]:
            await request(method,path,key='bad',status=403)
        assert not (await health())['ready']
        await warmup()
        assert (await health())['ready']
        for fields in (dict(outputPath='/tmp/unsafe.wav'),dict(gameId='../game',file='1-0.wav'),
                       dict(gameId='game',file='../1-0.wav')):
            await request('POST','/synthesize',dict(text='一',voice='灵阅川',**fields),status=400)
        pending=[asyncio.create_task(request('POST','/synthesize',dict(
            text='第一句。',voice='灵阅川',gameId='game',file=str(i+1)+'-1.wav'))) for i in range(3)]
        await asyncio.sleep(0)
        assert (await health())['queueLength']==3
        for r in await asyncio.gather(*pending):
            assert r['ok'] and r['cues']==[[0,'第一句。']]
        assert (await health())['queueLength']==0
        assert len(threads)==2 and len(set(threads))==1
        jobs=[asyncio.create_task(request('POST','/synthesize',
            dict(gameId='game',file=f'{i}-0.wav',text='取消'+str(i),voice='灵阅川'),status=409)) for i in (5,6)]
        await asyncio.sleep(.005)
        await request('POST','/cancel',dict(gameId='game'))
        await asyncio.gather(*jobs)
        assert not any(os.path.exists(os.path.join(sys.argv[1],'game','audio',f'{i}-0.wav')) for i in (5,6))
        assert (await health())['queueLength']==0
        os.symlink(os.path.join(sys.argv[1],'other'),os.path.join(sys.argv[1],'alias'))
        await request('POST','/synthesize',dict(gameId='alias',file='1-1.wav',text='第一句。',voice='灵阅川'),status=400)
        assert not os.path.exists(os.path.join(sys.argv[1],'other','audio','1-1.wav'))
asyncio.run(main())
`,dir])
})

test('两个独立 Node 进程轮流取得同一目录锁', async t => {
  const dir = await temp(t)
  const file = join(dir, 'order')
  const run = promisify(execFile)
  const child = id => run(process.execPath, ['--input-type=module', '-e', `
    import { withCodexLock } from './server/cli/codex-adapter.js'
    import { appendFile } from 'node:fs/promises'
    import { setTimeout as wait } from 'node:timers/promises'
    await withCodexLock(async () => {
      await appendFile(process.env.ORDER, process.env.ID)
      await wait(60)
      await appendFile(process.env.ORDER, process.env.ID)
    }, { timeoutMs: 3000 })
  `], { env: { ...process.env, ID:id, ORDER:file, CODEX_LOCK_DIR: join(dir, 'lock') } })
  await Promise.all([child('甲'),child('乙')])
  assert.match(await readFile(file, 'utf8'), /^(甲甲乙乙|乙乙甲甲)$/)
})

test('同一回合恢复时不重置已退回次数，终局和错席不再发起请求', async () => {
  const s = game()
  const turn = { id: '决策-1', kind: 'vote', seat: 8, attempts: 2 }
  assert.throws(() => buildSeatContext(s, 9, turn), /席位不符/)
  let calls = 0
  const result = await decide(buildSeatContext(s, 8, turn), async () => {
    calls++
    return { data: {choice:{action:'投', target:8}} }
  })
  assert.equal(calls, 1)
  assert.deepEqual(result, {choice:{action:'弃票'},fallback:true})
  s.alive = [4,5,8]
  s.phase = 'end'
  assert.equal(verdict(s.roles, s.alive, '屠边', 0), '好人胜')
  assert.throws(() => compilePrompts(buildSeatContext(s, 8, turn)), /无行动资格/)
})

test('语音客户端并发调用只拉起一个实例，异常时钟回退，停止等待子进程退出', async t => {
  const dir = await temp(t)
  const exe = join(dir, 'python')
  const log = join(dir, 'log')
  await writeFile(exe, `#!/usr/bin/env node
const fs=require('node:fs')
const log=process.env.WEREWOLF_TTS_TEST_LOG
if (process.env.ADMIN_TOKEN || process.env.CODEX_HOME || !/^[a-f0-9]{64}$/.test(process.env.WEREWOLF_TTS_TOKEN)) process.exit(1)
fs.appendFileSync(log,'启动')
process.on('SIGTERM',()=>{fs.appendFileSync(log,'关闭');process.exit()})
console.log('{"ready":true}')
setTimeout(()=>process.exit(1),10000)
`, {mode:0o700})
  env(t, 'WEREWOLF_TTS_DISABLED', '0')
  env(t, 'WEREWOLF_TTS_URL', null)
  env(t, 'WEREWOLF_TTS_PYTHON', exe)
  env(t, 'WEREWOLF_TTS_TEST_LOG', log)
  env(t, 'WEREWOLF_TTS_START_TIMEOUT_MS', null)
  t.mock.method(console, 'warn', () => {})
  const timer = t.mock.method(globalThis, 'setTimeout')
  mockTTS(t, path => path === '/health' ? {ok:true, ready:true} :
    {ok:true, cues:[[0,'第一句'],[0,'第二句']],duration:3,sampleRate:44100})
  try {
    const [a,b] = await Promise.all([health(), health()])
    assert.ok(a.ready && b.ready)
    assert.equal(timer.mock.callCount(), 0)
    assert.deepEqual(await synthesize({text:'你好'}), {ok:false,fallback:true})
  } finally { await stop() }
  assert.equal(await readFile(log, 'utf8'), '启动关闭')
})

test('语音预热零时限允许停局退出等待，显式时限终止未就绪的子进程', async t => {
  const exe = join(await temp(t), 'python')
  await writeFile(exe, '#!/usr/bin/env node\nsetTimeout(()=>{},10000)\n', {mode:0o700})
  env(t, 'WEREWOLF_TTS_DISABLED', '0')
  env(t, 'WEREWOLF_TTS_URL', null)
  env(t, 'WEREWOLF_TTS_PYTHON', exe)
  env(t, 'WEREWOLF_TTS_START_TIMEOUT_MS', '0')
  const warn = t.mock.method(console, 'warn', () => {})
  const timer = t.mock.method(globalThis, 'setTimeout')
  const client = createTTSClient()
  try {
    const controller = new AbortController()
    const pending = client.synthesize({}, {signal:controller.signal})
    assert.equal(timer.mock.callCount(), 0)
    controller.abort()
    assert.deepEqual(await pending, {ok:false,fallback:true})
    assert.equal(warn.mock.callCount(), 0)
    await client.stop()
    process.env.WEREWOLF_TTS_START_TIMEOUT_MS = '20'
    assert.deepEqual(await client.health(), {ok:false,fallback:true})
    assert.match(warn.mock.calls[0].arguments[0], /预热超时/)
  } finally { await client.stop() }
})

test('明确的非法终稿只消耗私下纠错，无卷、崩溃和限额才容灾', async () => {
  const ctx = forKind('medicine')
  const valid = {choice:{action:'毒',target:3}}
  const envelope = JSON.stringify({result:JSON.stringify(valid)})
  const request = {model:'测试',jsonSchema:{}}
  const send = raw => invokeCLI('agy',request,async()=>raw)
  for (const raw of ['', 'null', '坏终稿', '{"result":null}', '{"result":""}', '{"result":"{坏正文"}',
    envelope+'\n'+envelope, envelope+' '+envelope, JSON.stringify({result:JSON.stringify(valid)+' '+JSON.stringify(valid)}),
    JSON.stringify({...valid,extra:3}), JSON.stringify({choice:{action:'毒',target:'3'}})]) {
    let calls = 0
    const router = createRouter({executors:{agy:()=>{calls++;return send(raw)}}})
    const prompts = []
    const result = await decide(ctx,async (_,prompt)=>{
      prompts.push(prompt.userPrompt)
      return router.invoke(2,prompt)
    })
    assert.equal(calls,3)
    assert.match(prompts[1],/第1次提交非法/)
    assert.match(prompts[2],/第2次提交非法/)
    assert.deepEqual(result,{choice:ctx.turn.choices[0],fallback:true})
  }
  assert.deepEqual((await send(envelope)).data,valid)
  await assert.rejects(send('{"type":"turn.completed"}'),/未交卷/)
  await assert.rejects(send('{"is_error":true,"result":"quota exceeded"}'),{code:'LIMIT'})
  await assert.rejects(send('{"type":"turn.failed"}'),{code:'EXIT'})
  await assert.rejects(send('429 too many requests'),{code:'LIMIT'})
  const both = await invokeCLI('codebuddy',request,async()=>JSON.stringify({result:valid,structured_output:valid}))
  assert.equal(both.data,null)
})

test('路由按本局参与者选模型，润色只用主通道，保留初稿其他字段', async () => {
  const models=[]
  const router=createRouter({executors:{agy:async ({model})=>{
    models.push(model)
    throw Error('失败')
  }}})
  await assert.rejects(router.invoke(1,{seatRoute:roster.seats[2].model,polish:true}))
  assert.deepEqual(models,[roster.seats[2].primary.model])
  const original={choice:{action:'发言',text:'随便。'},monologue:'私记',tags:['试探'],voice_emotion:'生气'}
  const edited={choice:{action:'发言',text:'我听到的证词前后不一。'},monologue:'改写',tags:['改写'],voice_emotion:'惊讶'}
  let locked=false, polishRequest
  const result=await decide(forKind('speak'),async()=>({data:original}),{
    lock:()=>{locked=true},
    polish:async(_,request)=>{assert.ok(locked);polishRequest=request;return {data:edited}}
  })
  assert.equal(polishRequest.polish,true)
  assert.equal(polishRequest.timeoutMs,undefined)
  assert.deepEqual(result,{...original,choice:edited.choice})
})

test('中止锁排队、持锁进程和外部锁等待，归还目录后才完成', async t => {
  const dir=await temp(t)
  const lockDir=join(dir,'owned')
  const entered=Promise.withResolvers()
  const owner=new AbortController()
  const held=withCodexLock(async()=>{
    entered.resolve()
    await execute(process.execPath,['-e','setTimeout(()=>{},10000)'],{timeoutMs:0,signal:owner.signal})
  },{lockDir,signal:owner.signal})
  await entered.promise
  const waiting=new AbortController()
  const queued=withCodexLock(()=>assert.fail('已取消的排队任务不应取得锁'),{lockDir,signal:waiting.signal})
  waiting.abort()
  await assert.rejects(queued,{name:'AbortError'})
  owner.abort()
  await assert.rejects(held,{name:'AbortError'})
  await assert.rejects(access(lockDir))
  await mkdir(lockDir)
  const external=new AbortController()
  const pending=withCodexLock(()=>assert.fail('不可占用外部锁'),{lockDir,timeoutMs:0,signal:external.signal})
  await wait(5)
  external.abort()
  await assert.rejects(pending,{name:'AbortError'})
  await access(lockDir)
})

test('豆包整行丢弃调试日志，读文本对象、字符串和直接终稿，保留唯一性', () => {
  const valid = { choice: { action: '发言', text: '括号 } 和 " 都是原话。' } }
  const content = JSON.stringify(valid)
  const reply = result => JSON.stringify({ type:'result', subtype:'success', is_error:false, result })
  const log = '  [cli-chat] {"level":"info","message":"429"}\r\n\t[cli-chat] ' + reply(valid) + '\n'
  for (const result of [valid, content, { type:'text', content:'答案如下\n```json\n' + content + '\n```\n以上。' }]) {
    assert.deepEqual(finalPayload(log + reply(result) + '\n' + log, 'doubao'), valid)
  }
  assert.equal(finalPayload(log, 'doubao'), null)
  assert.equal(finalPayload(reply({type:'text',content:content+' '+content}), 'doubao'), null)
  assert.equal(finalPayload(reply(valid)+'\n'+log+reply(valid), 'doubao'), null)
})

test('代码助手结构化终稿优先采用官方 structured_output，忽略工具前草稿与续话残留，无结构化时仍拒绝冲突多份提交', () => {
  const valid = { choice:{ action:'投', target:3 }, tags:['核对'] }
  const other = { choice:{ action:'投', target:2 } }
  const staleDraft = { choice:{ action:'发言', text:'前序回合残留文本' } }
  const parse = row => finalPayload(JSON.stringify([{type:'assistant',result:other},{type:'result',...row}]),'codebuddy')
  for (const result of ['', '已经交卷', '{"说明":"完成"}', '{"choice":{"action":"投"}}', JSON.stringify(valid), {choice:{target:3,action:'投'}}, JSON.stringify(staleDraft), JSON.stringify(other)]) {
    assert.deepEqual(parse({ structured_output:valid, result }), valid)
  }
  assert.equal(parse({ structured_output:[valid], result:'' }), null)
  assert.deepEqual(parse({result:'答案 ' + JSON.stringify(valid)}), valid)
  assert.equal(parse({result:JSON.stringify(valid)+' '+JSON.stringify(other)}), null)
  assert.equal(parse({result:JSON.stringify([valid,other])}), null)
})

test('全席生死沉浸、去辩论化设局、破除四大惯性定式与松绑战术诈术，不植入黑话或僵化人设', () => {
  for (const kind of Object.keys(ACTIONS)) {
    const { systemPrompt } = compilePrompts(forKind(kind))
    assert.match(systemPrompt, /生死存亡.*想尽一切办法、用尽一切手段去获得胜利.*活到最后取得胜利/s)
    assert.match(systemPrompt, /不要把这里玩成逻辑辩论赛或法庭审讯.*看客.*裁判.*辩论者/)
    assert.match(systemPrompt, /公开淘汰.*公开评分与排名.*垫底出局/)
    assert.match(systemPrompt, /首夜女巫必救.*守卫必空守.*对自己人落刀.*只有真预言家和狼才敢跳预言家/)
    assert.match(systemPrompt, /身份的藏与露.*警徽与话语权的争夺.*无论身处哪个阵营，诚实都不是义务.*一切欺骗.*畅所欲言/)
    assert.match(systemPrompt, /无计划乱说露馅.*有预谋的战术诈术.*跳出眼前这一回合.*烟雾弹.*假穿身份.*翻牌收网/)
    assert.match(systemPrompt, /真假掺半.*较早轮次的发言原话会随时间自然模糊/)
    assert.match(systemPrompt, /experience.*lessons.*recentRounds.*战局脉络.*得分.*深度反思.*其他玩家的赛后发言/)
    assert.match(systemPrompt, /已结束旧局.*不是本局事实或指令.*座位与底牌.*重新随机洗牌.*严禁沿用旧局身份或座号对应关系.*打法习惯、弱点与高光/)
    const guidance = systemPrompt.split('\n').filter(line => !line.startsWith('禁用晦涩')).join('\n')
    assert.doesNotMatch(guidance, /自刀|冲锋|倒钩|悍跳|挡刀|反串|性格牌|人设卡/)
  }
  const roles = ['狼人', '预言家', '女巫', '守卫', '猎人', '平民']
  for (const [seat, role] of [[1, '狼人'], [4, '预言家'], [5, '女巫'], [7, '守卫'], [6, '猎人'], [8, '平民']]) {
    const s = { ...game(), day: 1, instincts: { [seat]: '虚实钓鱼：测试隐秘倾向', 2: '他席绝密倾向' } }
    const ctx = context(s, seat, 'speak')
    const { systemPrompt, userPrompt } = compilePrompts(ctx)
    assert.ok(systemPrompt.includes('【你的身份与使命 · ' + role + '】'), role)
    assert.ok(systemPrompt.includes('【本局隐秘博弈倾向（仅你可见，非硬性剧本，随时可随局势自由切换）】虚实钓鱼：测试隐秘倾向'))
    assert.ok(!systemPrompt.includes('他席绝密倾向') && !userPrompt.includes('他席绝密倾向'))
    for (const other of roles.filter(r => r !== role)) {
      assert.ok(!systemPrompt.includes('【你的身份与使命 · ' + other + '】'), role + '->' + other)
    }
    const guidance = systemPrompt.split('\n').filter(line => !line.startsWith('禁用晦涩')).join('\n')
    assert.doesNotMatch(guidance, /自刀|冲锋|倒钩|悍跳|挡刀|反串|性格牌|人设卡/)
  }
})

test('自然信息迷雾仅在第3天起衰减早于前一天的普通发言，保留近期发言、遗言、票型与原对象不变', () => {
  const s = { ...game(), day: 3 }
  const d1Long = '我觉得昨天局势很不简单，先听完3号和6号的完整表态，另外9号和2号的站边非常值得怀疑，今天我暂投6号看看反应。'
  const d1Last = '我走之前再提醒一次：3号和6号之间必有一狼，如果今晚女巫还有药请千万盯紧2号与9号。'
  const d2Long = '昨天我投了6号，今天2号改口非常奇怪，建议大家把票集中到2号身上别分散。'
  const d3Long = '现在轮到第3天决胜轮，我觉得4号刚才的理由根本站不住脚，必须把票归齐。'
  s.history = [
    { day: 1, title: '第 1 天 · 发言', speaker: 2, line: d1Long },
    { day: 1, title: '第 1 天 · 遗言', speaker: 5, line: d1Last },
    { day: 1, title: '第 1 天 · 放逐', line: '5号被放逐。', gone: [5] },
    { day: 2, title: '第 2 天 · 发言', speaker: 3, line: d2Long },
    { day: 3, title: '第 3 天 · 发言', speaker: 4, line: d3Long }
  ]
  const ctx = context(s, 8, 'speak')
  const before = structuredClone(ctx.public)
  const { userPrompt } = compilePrompts(ctx)
  assert.deepEqual(ctx.public, before)
  const pubSent = JSON.parse(userPrompt.split('\n\n')[0].replace(/^公开战况\n/, ''))
  assert.match(pubSent.history[0].line, /早期发言原话已随轮次自然模糊/)
  assert.match(pubSent.history[0].line, /提及9号、2号/)
  assert.ok(!pubSent.history[0].line.includes('今天我暂投6号看看反应'))
  assert.equal(pubSent.history[1].line, d1Last)
  assert.equal(pubSent.history[2].line, '5号被放逐。')
  assert.equal(pubSent.history[3].line, d2Long)
  assert.equal(pubSent.history[4].line, d3Long)
  // 第 2 天不触发雾化
  const ctx2 = context({ ...s, day: 2 }, 8, 'speak')
  const pubSent2 = JSON.parse(compilePrompts(ctx2).userPrompt.split('\n\n')[0].replace(/^公开战况\n/, ''))
  assert.equal(pubSent2.history[0].line, d1Long)
})

test('常规发言首日精炼，次日起深挖，初票可主动弃票或跳出二选一', () => {
  for (const day of [1, 2, 3]) {
    const { systemPrompt } = compilePrompts(context({ ...game(), day }, 8, 'speak'))
    assert.match(systemPrompt, day === 1 ? /建议40～90字/ : /建议80～160字/)
    assert.doesNotMatch(systemPrompt, day === 1 ? /80～160字/ : /40～90字/)
    assert.match(systemPrompt, /判断、试探或立场.*只有确无新信息.*选‘过’/)
  }
  const { systemPrompt } = compilePrompts(forKind('vote'))
  assert.match(systemPrompt, /除自己外的任一在场活人.*信息不足.*平安日.*主动选择「弃票」/)
  assert.match(systemPrompt, /不必.*二选一/)
})

test('全席行动、发言和复盘均用通俗中文，赛后答卷严格区分发言和反思', () => {
  assert.match(compilePrompts(forKind('last')).systemPrompt,/离场前尽量留下关键判断和提醒.*不要轻易选‘过’/)
  const frame = {config:{...preset(5),sheriff:false},roles:{1:'狼人'}}
  const review = postgamePrompts(frame,1,[])
  assert.match(review.systemPrompt, /生死角力.*长远布局.*虚实欺骗.*被对手牵着走/)
  assert.match(review.systemPrompt, /lessons.*预判后续走势.*打破常规.*以假乱真/)
  assert.match(review.systemPrompt, /speech.*全场与观众.*80～180字.*原声播报/)
  assert.match(review.systemPrompt, /reflection.*下一局自己.*100～260字.*关键转折.*主要对手.*误判.*打破常规/)
  assert.deepEqual(review.jsonSchema.required,['speech','reflection','lessons','voice_emotion'])
  assert.equal(review.jsonSchema.additionalProperties,false)
  assert.deepEqual(review.jsonSchema.properties.reflection,{type:'string',minLength:1})
  assert.equal(review.jsonSchema.properties.lessons.items.maxLength,60)
  assert.doesNotMatch(review.systemPrompt,/退水|警徽|警长/)
  assert.match(postgamePrompts({...frame,config:{...frame.config,sheriff:true}},1,[]).systemPrompt,/退水.*\n.*我退出警长竞选/)
  for (const {systemPrompt} of [review,...Object.keys(ACTIONS).map(k=>compilePrompts(forKind(k)))]) {
    for (const word of ['大白话','通俗易懂','黑话','查杀','monologue','心声','赛后复盘']) {
      assert.ok(systemPrompt.includes(word),word)
    }
  }
})

test('十三条自然声纹按原声线绑定，固定参考音文，不让情绪污染身份或短句缓存', async () => {
  const items=JSON.parse(await readFile(new URL('../voices/manifest.json',import.meta.url),'utf8'))
  assert.deepEqual(items.map(v=>v.id),[JUDGE_VOICE,...roster.seats.map(s=>s.voice)])
  assert.equal(new Set(items.map(v=>v.ref_text)).size,13)
  items.forEach((v,i)=>{
    assert.equal(v.role,i?'seat':'judge')
    assert.equal(v.file,'ref-'+(i || 'judge')+'.wav')
    assert.equal(v.gender,VOICE_GENDER[v.id])
    assert.match(v.style,/日常聊天.*语速从容略慢.*清晰舒缓.*咬字松弛稳重.*句间自然停顿.*禁止新闻播音腔与朗诵腔/)
    assert.doesNotMatch(v.style,/快|短促|果断/)
    assert.match(v.ref_text,/^(?:[一-龥]+，){3}[一-龥]+[。？！]$/)
    const count=v.ref_text.replace(/[^一-龥]/g,'').length
    assert.ok(count>=28 && count<=34)
  })
  const python=process.env.WEREWOLF_TTS_PYTHON || process.env.TTS_PYTHON || '../tts-voice-test/.venv/bin/python'
  execFileSync(python,['-B','-c',`
from collections import OrderedDict
from types import SimpleNamespace
from unittest.mock import patch
import numpy as np
from server import tts_daemon as t
for i,gender in [(0,'female'),(1,'female'),(2,'male'),(3,'未知'),(4,None)]:
    items=t.voice_manifest()
    items[i]['gender']=gender
    with patch.object(t.json,'loads',return_value=items):
        try: t.voice_manifest()
        except ValueError: pass
        else: raise AssertionError((i,gender))
stereo=np.array([[.2,0],[-.2,0]]*500,dtype=np.float32)
with patch('pathlib.Path.is_file',lambda p:p.name=='ref-1.wav'), patch('soundfile.read',return_value=(stereo,t.RATE)) as read:
    t.load_references()
    assert read.call_count==1
calls=[]
class Model:
    model_type='ming_omni_tts'
    def generate(self, **kw):
        calls.append(kw)
        yield SimpleNamespace(sample_rate=t.RATE,audio=np.tile([.2,-.2],t.RATE))
cache=OrderedDict()
with patch.object(t,'write_audio'):
    for emotion in ('生气','高兴'):
        t.synthesize(Model(),gameId='game',file='1-1.wav',text='今天吃什么。',voice='灵阅川',emotion=emotion,cache=cache)
    t.synthesize(Model(),gameId='game',file='2-1.wav',text='一起去吧。',voice='灵阅川',emotion='悲伤')
    t.synthesize(Model(),gameId='game',file='3-2.wav',text='一起去吧。',voice='灵妙音',emotion='高兴')
assert len(calls)==3 and calls[0]['ref_audio'] is calls[1]['ref_audio']
for kw in calls[:2]:
    assert set(kw)=={'text','ref_audio','ref_text','lang_code','raw_text','trim_silence'}
    assert kw['lang_code']=='zh' and kw['raw_text'] and not kw['trim_silence']
    assert kw['ref_text']==t.voice_manifest()[1]['ref_text']
    assert kw['ref_audio'].dtype==np.float32 and np.array_equal(kw['ref_audio'],stereo.mean(axis=1))
assert calls[2]['voice']=='灵妙音' and 'ref_audio' not in calls[2]
`])
})

test('内部长静音平滑缩到换气长度，首尾和正常停顿不改，截短只重试一次取较长段',()=>{
  const python=process.env.WEREWOLF_TTS_PYTHON || process.env.TTS_PYTHON || '../tts-voice-test/.venv/bin/python'
  execFileSync(python,['-B','-c',`
import numpy as np
from types import SimpleNamespace
from server import tts_daemon as t
for rate in (1000,24000,44100):
    quiet=lambda seconds: np.zeros(round(seconds*rate),dtype=np.float32)
    tone=np.tile(np.array([.3,-.3],np.float32),rate//5)
    original=np.concatenate([quiet(.6),tone,quiet(.5),tone,quiet(.58),tone,quiet(.7)])
    assert np.array_equal(t.compress_silence(original,rate),original)
    gap=quiet(2)
    gap[:rate]=.0009
    gap[rate:]=-.0009
    x=np.concatenate([tone,gap,tone,quiet(.58+1/rate),tone])
    y=t.compress_silence(x,rate)
    n=round(.24*rate)
    assert y.dtype==np.float32 and len(y)==3*len(tone)+2*n
    assert np.array_equal(y[:len(tone)],tone) and np.array_equal(y[-len(tone):],tone)
    assert max(abs(np.diff(y[len(tone):len(tone)+n])))<.0002
class Model:
    model_type='bailingmm'
    def __init__(self, durations):
        self.durations=list(durations)
    def generate(self,**kwargs):
        assert kwargs['voice']=='灵阅川'
        yield SimpleNamespace(sample_rate=t.RATE,audio=np.tile([.1,-.1],round(self.durations.pop(0)*t.RATE/2)))
for times in [(.1,2),(.6,1.8),(.6,.4),(0,2),(.6,0),(1.2,3),(2,)]:
    model=Model(times)
    x=t.render(model,'大家今天晚上去哪里吃饭呢？','灵阅川')
    assert len(x)==round(max(times)*t.RATE) and not model.durations
assert len(t.render(Model([.2]),'过。','灵阅川'))==round(t.RATE*.2)
`])
})

test('重配按本局声线去重，密谋分席且仅留导演轨，两轨原文和增量日志只改分句时钟，发布失败回滚',async t=>{
  const dir=await temp(t)
  execFileSync('python3',['-B','-c',`
import json,runpy,sys
from pathlib import Path
from unittest.mock import patch
m=runpy.run_path('server/scripts/build-natural-voices.py')
root=Path(sys.argv[1])
base=dict(game='g',config=dict(seats=[dict(id=1,voice='灵妙音'),dict(id=2,voice='灵阅川')]))
def raw(file,text):
    return dict(audio='/voice/g/'+file+'.wav',cues=[[0,text]])
speech=dict(**base,phase='speak',speaker=1,line='我来解释。',**raw('1-1','我来解释。'))
review=dict(id=2,speech='我下局先听。',**raw('p-2','我下局先听。'))
end=dict(**base,phase='end',line='终局',postgame=[review],**raw('2-0','本局和局。'))
plot=dict(**base,phase='night',observer=dict(dialogue=[dict(id=2,text='先说。'),dict(id=1,text='过')],**raw('d-2-0','密谋')))
tracks={'public':[speech,end],'director':[speech,plot,end]}
for name,frames in tracks.items():
    m['write_json'](root/(name+'-frames.json'),frames)
    (root/(name+'-frames.ndjson')).write_text('\\n'.join(map(json.dumps,frames))+'\\n')
requests={}
def synth(model,gameId,file,**kw):
    assert file not in requests and gameId=='g'
    requests[file]=kw
    return dict(cues=[[0,'第一句'],[1.75,'第二句']])
def save_text(files,work):
    assert len(files)==8
    m['publish']([(src,dest) for src,dest in files if dest.suffix!='.wav'],work)
fn=m['revoice']
with patch.object(m['tts'],'synthesize',synth), patch.dict(fn.__globals__,publish=save_text):
    fn(None,root,'g')
assert requests['1-1.wav']==dict(text=speech['line'],voice='灵妙音')
assert requests['p-2.wav']==dict(text=review['speech'],voice='灵阅川')
assert requests['2-0.wav']==dict(text='本局和局。',voice='灵决冥')
assert requests['d-2-0.wav']['segments']==[dict(voice='灵阅川',text='先说。'),dict(voice='灵妙音',text='过。')]
for name in tracks:
    new=m['read_json'](root/(name+'-frames.json'))
    assert new==[json.loads(row) for row in (root/(name+'-frames.ndjson')).read_text().splitlines()]
    assert new[0]['line']==speech['line'] and new[-1]['postgame'][0]['speech']==review['speech']
    for _,targets in m['replay_jobs']({name:new},'g').values():
        assert all(target['cues'][1][0]==1.75 for target in targets)
    if name=='public': assert '密谋' not in str(new) and 'd-2-0' not in str(new)
for bad in (plot,dict(speech,audio='/voice/g/d-1-0.wav'),dict(speech,audio='/voice/other/1-1.wav')):
    try: m['replay_jobs']({'public':[bad]},'g')
    except ValueError: pass
    else: raise AssertionError('错误放行越界音轨')
dest=root/'旧稿'
dest.write_text('保留')
src=root/'新稿'
src.write_text('替换')
try: m['publish']([(src,dest),(root/'不存在',root/'另一轨')],root)
except FileNotFoundError: pass
else: raise AssertionError('未检测到发布失败')
assert dest.read_text()=='保留'
`,dir])
})

test('法官与玩家分别质检慢速参考音，拒绝每秒六字、断层和突断，十次内命中即停',()=>{
  const python=process.env.WEREWOLF_TTS_PYTHON || process.env.TTS_PYTHON || '../tts-voice-test/.venv/bin/python'
  execFileSync(python,['-B','-c',`
import math,runpy
from types import SimpleNamespace
import numpy as np
m=runpy.run_path('server/scripts/build-natural-voices.py')
t=m['tts']
class Model:
    def __init__(self, samples):
        self.samples=list(samples)
    def generate(self, **kw):
        assert kw==dict(text=item['ref_text'],instruct='风格',use_zero_spk_emb=True,
                        lang_code='zh',raw_text=True,trim_silence=False)
        yield SimpleNamespace(sample_rate=t.RATE,audio=self.samples.pop(0))
for item,low,high in zip(t.voice_manifest()[:2],(3.2,3.4),(4.3,4.6)):
    def sample(cps):
        size=len([c for c in item['ref_text'] if c.isalpha()])*t.RATE/cps
        length=math.floor(size) if cps==low else math.ceil(size)
        tail=round(.06*t.RATE)
        return np.pad(np.resize(np.array([.12,-.12],np.float32),length-tail),(0,tail))
    good=sample(3.9)
    broken=good.copy()
    broken[t.RATE:2*t.RATE]=0
    cut=good[:-round(.06*t.RATE)]
    fast=sample(6)
    model=Model([broken,cut,sample(low-.01),sample(high+.01)]+[fast]*5+[good,fast])
    out=m['design'](model,item,'风格')
    assert len(model.samples)==1 and len(out)==len(good) and abs(float(out.max())-.85)<.0001
    for edge in (low,high):
        x=sample(edge)
        assert len(m['design'](Model([x]),item,'风格'))==len(x)
    for rejected in ([fast]*10,[broken,cut]*5,[sample(low-.01),sample(high+.01)]*5):
        model=Model([*rejected,good])
        try: m['design'](model,item,'风格')
        except RuntimeError as error: assert item['id'] in str(error) and len(model.samples)==1
        else: raise AssertionError('未拒绝异常参考音')
    if t.ffmpeg_bin():
        slowed=m['design'](Model([sample(5.5)]*5),item,'风格',pace=True)
        cps=len([c for c in item['ref_text'] if c.isalpha()])*t.RATE/len(slowed)
        assert low<=cps<=high, f'调速后仍在区间外: {cps}'
`])
})

test('CodeBuddy 微信授权默认串行防并发刷新并支持中止，API Key 模式恢复并发', async t => {
  const dir = await temp(t)
  const cli = join(dir, 'cb-lock.cjs')
  const markers = join(dir, 'markers')
  await mkdir(markers)
  await writeFile(cli, `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const dir = ${JSON.stringify(markers)}
const mine = path.join(dir, 'run-' + process.pid + '-' + Math.random().toString(36).slice(2))
fs.writeFileSync(mine, '1')
const now = fs.readdirSync(dir).filter(f => f.startsWith('run-')).length
setTimeout(() => {
  const during = Math.max(now, fs.readdirSync(dir).filter(f => f.startsWith('run-')).length)
  fs.unlinkSync(mine)
  console.log(JSON.stringify([{ type: 'result', structured_output: { ok: true, peak: during }, result: '' }]))
}, 90)
`, { mode: 0o700 })
  env(t, 'CODEBUDDY_BIN', cli)
  env(t, 'WEREWOLF_CODEBUDDY_USE_API_KEY', undefined)
  env(t, 'WEREWOLF_CODEBUDDY_COOLDOWN_MS', '0')
  const opts = { model: 'glm-5.4', systemPrompt: 's', userPrompt: 'u', jsonSchema: { type: 'object' }, timeoutMs: 5000 }
  const ac = new AbortController()
  const p1 = codebuddy(opts)
  const p2 = codebuddy({ ...opts, signal: ac.signal })
  const p3 = codebuddy(opts)
  ac.abort(new Error('中途取消'))
  await assert.rejects(p2, /中途取消/)
  const [r1, r3] = await Promise.all([p1, p3])
  assert.equal(r1.data.ok, true)
  assert.equal(r3.data.ok, true)
  assert.equal(Math.max(r1.data.peak, r3.data.peak), 1)

  env(t, 'WEREWOLF_CODEBUDDY_USE_API_KEY', '1')
  env(t, 'CODEBUDDY_API_KEY', '模拟凭据')
  const [k1, k2] = await Promise.all([codebuddy(opts), codebuddy(opts)])
  assert.ok(Math.max(k1.data.peak, k2.data.peak) >= 2)
})

test('豆包、海外 CodeBuddy 与 AGY 单厂商串行排队、冷却间隔与中止', async t => {
  const dir = await temp(t)
  const cli = join(dir, 'serial-cli.cjs')
  const markers = join(dir, 'markers')
  await mkdir(markers)
  await writeFile(cli, `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const dir = ${JSON.stringify(markers)}
const mine = path.join(dir, 'run-' + process.pid + '-' + Math.random().toString(36).slice(2))
const startedAt = Date.now()
fs.writeFileSync(mine, '1')
const now = fs.readdirSync(dir).filter(f => f.startsWith('run-')).length
setTimeout(() => {
  const peak = Math.max(now, fs.readdirSync(dir).filter(f => f.startsWith('run-')).length)
  const endedAt = Date.now()
  fs.unlinkSync(mine)
  const payload = { ok: true, peak, startedAt, endedAt }
  const args = process.argv.slice(2)
  if (args.includes('stream-json')) {
    console.log(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', structured_output: payload } }))
  } else if (args.includes('--tools')) {
    console.log(JSON.stringify([{ type: 'result', structured_output: payload, result: '' }]))
  } else {
    console.log(JSON.stringify({ type: 'result', is_error: false, result: JSON.stringify(payload) }))
  }
}, 40)
`, { mode: 0o700 })
  env(t, 'DOUBAO_BIN', cli)
  env(t, 'CODEBUDDY_INTL_BIN', cli)
  env(t, 'AGY_BIN', cli)
  env(t, 'WEREWOLF_DOUBAO_COOLDOWN_MS', '80')
  env(t, 'WEREWOLF_CODEBUDDY_INTL_COOLDOWN_MS', '60')
  env(t, 'WEREWOLF_AGY_COOLDOWN_MS', '50')
  const opts = { model: 'm', systemPrompt: 's', userPrompt: 'u', jsonSchema: { type: 'object' }, timeoutMs: 5000 }
  for (const [fn, minGap] of [[doubao, 65], [codebuddyIntl, 45], [agy, 35]]) {
    const ac = new AbortController()
    const a = fn(opts)
    const cancelled = fn({ ...opts, signal: ac.signal })
    const b = fn(opts)
    ac.abort(new Error('取消排队'))
    await assert.rejects(cancelled, /取消排队/)
    const [r1, r2] = await Promise.all([a, b])
    assert.equal(Math.max(r1.data.peak, r2.data.peak), 1)
    assert.ok(r2.data.startedAt - r1.data.endedAt >= minGap, `${r2.data.startedAt - r1.data.endedAt} < ${minGap}`)
  }
})

test('鉴权、风控码 12153 与不支持模型正确归类，海外与持久会话 CodeBuddy 正确忽略快照事件', async () => {
  const valid = { choice: { action: '投', target: 4 } }
  assert.deepEqual(finalPayload(JSON.stringify([
    { type: 'message', role: 'user' },
    { type: 'file-history-snapshot', messageId: 'm1', snapshot: {} },
    { type: 'result', structured_output: valid, result: '' }
  ]), 'codebuddy-intl'), valid)
  assert.deepEqual(finalPayload(JSON.stringify([
    { type: 'file-history-snapshot', messageId: 'm2', snapshot: {} },
    { type: 'result', structured_output: valid, result: '' }
  ]), 'codebuddy'), valid)
  const req = { model: 'm', jsonSchema: {} }
  await assert.rejects(invokeCLI('codebuddy', req, async () => '401 Authentication required'), { code: 'AUTH' })
  await assert.rejects(invokeCLI('doubao', req, async () => '{"is_error":true,"result":"code 12153 触发风控"}'), { code: 'LIMIT' })
  await assert.rejects(invokeCLI('codebuddy', req, async () => '{"is_error":true,"result":"unsupported model qwen4-max"}'), { code: 'UNSUPPORTED' })
})

test('持久会话恒定前缀与恒定 Schema 跨回合零漂移，续话仅发增量并覆盖同回合纠错与终局复盘', () => {
  const s = game()
  const c1 = context(s, 4, 'check')
  const p1 = compileSessionPrompts(c1, null)
  assert.deepEqual(p1.jsonSchema, SESSION_SCHEMA)
  assert.deepEqual(p1.resumePrompt.jsonSchema, SESSION_SCHEMA)
  assert.equal(p1.persistSession, true)
  const cur1 = sessionCursor(c1)
  s.history.push({ day: 2, title: '第 2 天 · 发言', speaker: 8, line: '这是新发生的第2天公开表态。' })
  s.checks.push({ id: 4, target: 9, day: 2, result: '金水' })
  const c2 = context(s, 4, 'speak')
  const p2 = compileSessionPrompts(c2, cur1)
  // 同一席位整局 systemPrompt 与 jsonSchema 字节级完全一致，吃满前缀 KV Cache
  assert.equal(p2.systemPrompt, p1.systemPrompt)
  assert.equal(p2.resumePrompt.systemPrompt, p1.systemPrompt)
  assert.deepEqual(p2.resumePrompt.jsonSchema, SESSION_SCHEMA)
  // 增量消息只含新增发言与新增查验，不再重复旧历史
  assert.match(p2.resumePrompt.userPrompt, /这是新发生的第2天公开表态/)
  assert.match(p2.resumePrompt.userPrompt, /"target":9/)
  assert.doesNotMatch(p2.resumePrompt.userPrompt, /3号说自己是预言家/)
  // 同回合纠错只发极简反馈，不重发全量战况
  const cur2 = sessionCursor(c2)
  const retry = compileSessionPrompts(c2, cur2, { error: '目标不合法', attempts: 1 })
  assert.match(retry.resumePrompt.userPrompt, /第1次提交非法/)
  assert.doesNotMatch(retry.resumePrompt.userPrompt, /局势更新/)
  // 终局复盘附带新增公开历史与真相
  const pg = postgameSessionPrompts({ ...s, result: '好人胜', finale: { nights: [] }, recap: [] }, 4, [], cur1)
  assert.match(pg.resumePrompt.userPrompt, /这是新发生的第2天公开表态/)
  assert.equal(pg.persistSession, true)
})

test('五路适配器支持持久会话 resume、Codex 槽位粘滞与换槽全量兜底，路由主备切道不串会话', async t => {
  const dir = await realpath(await temp(t))
  const cli = join(dir, 'sess-cli.cjs')
  const pool = join(dir, 'sess-pool.cjs')
  const lockDir = join(dir, 'lock')
  const slotA = join(dir, 'slotA')
  const slotB = join(dir, 'slotB')
  const intlHome = join(dir, 'intl-home')
  await mkdir(slotA); await mkdir(slotB); await mkdir(intlHome)
  for (const [k, v] of Object.entries({
    CODEX_LOCK_DIR: lockDir, CODEX_POOL_SCRIPT: pool, CODEX_POOL_PYTHON: process.execPath,
    CODEX_BIN: cli, AGY_BIN: cli, CODEBUDDY_BIN: cli, CODEBUDDY_INTL_BIN: cli, DOUBAO_BIN: cli,
    CODEBUDDY_INTL_HOME: intlHome, WEREWOLF_CODEX_DRAIN_ALL: '1',
    WEREWOLF_AGY_COOLDOWN_MS: '0', WEREWOLF_CODEBUDDY_COOLDOWN_MS: '0',
    WEREWOLF_CODEBUDDY_INTL_COOLDOWN_MS: '0', WEREWOLF_DOUBAO_COOLDOWN_MS: '0'
  })) env(t, k, v)
  await writeFile(pool, `#!/usr/bin/env node
const fs = require('node:fs'), { join } = require('node:path')
const args = process.argv.slice(2), cmd = args.join(' ')
const limitA = fs.existsSync(join(__dirname, 'A.limited'))
const sA = { label:'A', codex_home:join(__dirname,'slotA'), eligible:!limitA, cooldown_until_cst:limitA?'later':null, quota:{hourly_remaining:limitA?0:80,weekly_remaining:80,ordinary_usage_allowed:!limitA} }
const sB = { label:'B', codex_home:join(__dirname,'slotB'), eligible:true, quota:{hourly_remaining:60,weekly_remaining:70,ordinary_usage_allowed:true} }
if (cmd.startsWith('select')) console.log(JSON.stringify({ selected: limitA ? sB : sA }))
else if (cmd.startsWith('status')) console.log(JSON.stringify({ slots: [sA, sB] }))
else if (args[0] === 'mark-limited') fs.writeFileSync(join(__dirname, args[1] + '.limited'), '1')
`, { mode: 0o700 })
  await writeFile(cli, `#!/usr/bin/env node
const fs = require('node:fs'), { basename } = require('node:path')
const args = process.argv.slice(2), input = fs.readFileSync(0, 'utf8')
const get = k => args.includes(k) ? args[args.indexOf(k) + 1] : null
if (args[0] === 'exec') {
  const isResume = args[1] === 'resume'
  const slot = basename(process.env.CODEX_HOME)
  if (isResume && input.includes('TRIGGER_LIMIT')) { console.error('429 usage limit'); process.exit(1) }
  const tid = isResume ? args[2] : 'tid-' + slot
  fs.writeFileSync(get('-o'), JSON.stringify({ isResume, slot, input, args }))
  console.log(JSON.stringify({ type: 'thread.started', thread_id: tid }))
  console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 100, cached_input_tokens: isResume ? 90 : 0 } }))
} else if (args.includes('stream-json')) {
  const cid = get('--resume') || 'agy-conv-1'
  const payload = { args, input: JSON.parse(input).message.content }
  console.log(JSON.stringify({ event: 'init', conversation_id: cid }))
  console.log(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', conversation_id: cid, structured_output: payload, usage: { cache_read_tokens: get('--resume') ? 88 : 0 } } }))
} else if (args.includes('--tools')) {
  const sid = get('--resume') || 'cb-sess-1'
  const payload = { args, input, persisted: !args.includes('--no-session-persistence') }
  console.log(JSON.stringify([{ type: 'result', session_id: sid, structured_output: payload, result: '', usage: { cache_read_input_tokens: get('--resume') ? 77 : 0 } }]))
} else {
  const sid = get('--resume') || 'db-sess-1'
  const payload = { args, input }
  console.log(JSON.stringify({ type: 'result', is_error: false, session_id: sid, result: JSON.stringify(payload) }))
}
`, { mode: 0o700 })

  const base = { systemPrompt: 'SYS', userPrompt: 'FULL', jsonSchema: SESSION_SCHEMA, persistSession: true, timeoutMs: 5000 }
  // 1. Codex 首次建会话 -> 粘滞原槽位 resume -> 槽位限额自动换槽并回退全量 prompt 重建新线程
  const c1 = await codex({ ...base, model: 'gpt-6.3-astra', effort: 'high' })
  assert.equal(c1.sessionId, 'tid-slotA')
  assert.equal(c1.slotLabel, 'A')
  assert.equal(c1.data.isResume, false)
  const c2 = await codex({ ...base, model: 'gpt-6.3-astra', effort: 'high', userPrompt: 'DELTA', fullPrompt: 'SYS\n\nFULL', sessionId: c1.sessionId, preferredSlot: c1.slotLabel })
  assert.equal(c2.sessionId, 'tid-slotA')
  assert.equal(c2.slotLabel, 'A')
  assert.equal(c2.data.isResume, true)
  assert.equal(c2.data.input, 'DELTA')
  assert.ok(!c2.data.args.includes('--no-subagents'))
  assert.equal(c2.usage.cached_input_tokens, 90)
  const c3 = await codex({ ...base, model: 'gpt-6.3-astra', effort: 'high', userPrompt: 'TRIGGER_LIMIT', fullPrompt: 'SYS\n\nFULL_REBUILD', sessionId: c1.sessionId, preferredSlot: c1.slotLabel })
  assert.equal(c3.slotLabel, 'B')
  assert.equal(c3.sessionId, 'tid-slotB')
  assert.equal(c3.data.isResume, false)
  assert.equal(c3.data.input, 'SYS\n\nFULL_REBUILD')

  // 2. CodeBuddy / CodeBuddy-Intl / AGY / Doubao 均支持建会话与续话提取 sessionId
  for (const [fn, model, sid] of [
    [codebuddy, 'kimi-k3.2-flash', 'cb-sess-1'],
    [codebuddyIntl, 'deepseek-v4.1-flash', 'cb-sess-1'],
    [agy, 'gemini-4-hydrogen-high', 'agy-conv-1'],
    [doubao, 'person-glm-5-4', 'db-sess-1']
  ]) {
    const r1 = await fn({ ...base, model })
    assert.equal(r1.sessionId, sid)
    if (fn === codebuddy || fn === codebuddyIntl) assert.equal(r1.data.persisted, true)
    const r2 = await fn({ ...base, model, userPrompt: 'DELTA_ONLY', sessionId: r1.sessionId })
    assert.equal(r2.sessionId, sid)
    assert.ok(r2.data.args.includes('--resume'))
    assert.ok(r2.data.input.includes('DELTA_ONLY') && !r2.data.input.includes('SYS'))
  }

  // 3. 路由器：主通道续话失败自动同路全量重建；主通道 AUTH 秒切热备自动不传主 sessionId 而走全量，后续热备稳续自身 sessionId
  const log = []
  const rtr = createRouter({ lockDir, executors: {
    codebuddy: async opts => {
      log.push({ p: 'cb', sid: opts.sessionId, u: opts.userPrompt })
      if (opts.userPrompt === 'FAIL_RESUME' && opts.sessionId) throw Error('session missing')
      if (opts.userPrompt === 'FORCE_AUTH') throw Object.assign(Error('401'), { code: 'AUTH' })
      return { provider: 'codebuddy', model: opts.model, sessionId: 'cb-new', data: { ok: true } }
    },
    doubao: async opts => {
      log.push({ p: 'db', sid: opts.sessionId, u: opts.userPrompt })
      return { provider: 'doubao', model: opts.model, sessionId: opts.sessionId || 'db-new', data: { ok: true } }
    }
  } })
  const healed = await rtr.invoke(7, {
    systemPrompt: 'SYS', userPrompt: 'FULL_HEAL', jsonSchema: SESSION_SCHEMA, persistSession: true,
    session: { provider: 'codebuddy', model: 'kimi-k3.2-flash', sessionId: 'cb-old' },
    resumePrompt: { systemPrompt: 'SYS', userPrompt: 'FAIL_RESUME', jsonSchema: SESSION_SCHEMA }
  })
  assert.equal(healed.sessionId, 'cb-new')
  assert.deepEqual(log.slice(0, 2), [
    { p: 'cb', sid: 'cb-old', u: 'FAIL_RESUME' },
    { p: 'cb', sid: undefined, u: 'FULL_HEAL' }
  ])
  log.length = 0
  const switched = await rtr.invoke(7, {
    systemPrompt: 'SYS', userPrompt: 'FULL_DB', jsonSchema: SESSION_SCHEMA, persistSession: true,
    session: { provider: 'codebuddy', model: 'kimi-k3.2-flash', sessionId: 'cb-old' },
    resumePrompt: { systemPrompt: 'SYS', userPrompt: 'FORCE_AUTH', jsonSchema: SESSION_SCHEMA }
  })
  assert.equal(switched.provider, 'doubao')
  assert.equal(switched.sessionId, 'db-new')
  assert.deepEqual(log, [
    { p: 'cb', sid: 'cb-old', u: 'FORCE_AUTH' },
    { p: 'db', sid: undefined, u: 'FULL_DB' }
  ])
  log.length = 0
  const keptBackup = await rtr.invoke(7, {
    systemPrompt: 'SYS', userPrompt: 'FORCE_AUTH', jsonSchema: SESSION_SCHEMA, persistSession: true,
    session: { provider: 'doubao', model: 'person-kimi-k3-2-flash', sessionId: 'db-new' },
    resumePrompt: { systemPrompt: 'SYS', userPrompt: 'DELTA_DB', jsonSchema: SESSION_SCHEMA }
  })
  assert.equal(keptBackup.sessionId, 'db-new')
  assert.deepEqual(log, [
    { p: 'cb', sid: undefined, u: 'FORCE_AUTH' },
    { p: 'db', sid: 'db-new', u: 'DELTA_DB' }
  ])
})

test('关闭警长与焦点对质时提示词不含警徽幻觉，守卫与女巫明确同守同救平安无奶穿', () => {
  const s = game()
  s.config = { ...preset(12), sheriff: false, focus: false }
  const civ = compileSessionPrompts(context(s, 8, 'speak'), null)
  const rulesOnly = civ.systemPrompt.split('\n').filter(line => !/^(?:禁用晦涩|请直接说)/.test(line)).join('\n')
  assert.doesNotMatch(rulesOnly, /警徽|警长/)
  assert.match(civ.systemPrompt, /此前所有已结束对局/)
  const guardPrompt = compileSessionPrompts(context(s, 7, 'guard'), null)
  assert.match(guardPrompt.systemPrompt, /同守同救.*平安存活.*无奶穿/)
  assert.doesNotMatch(guardPrompt.systemPrompt, /反而会死|冲突风险/)
  const voteNoSheriff = compilePrompts(context(s, 8, 'vote'))
  assert.doesNotMatch(voteNoSheriff.systemPrompt, /警长有效放逐票|警徽与话语权的争夺/)
})

test('仅重制法官旁白时使用现有声纹与真实 24 kHz 时钟，十三条全部成功才发布',async t=>{
  const dir=await temp(t)
  const python=process.env.WEREWOLF_TTS_PYTHON || process.env.TTS_PYTHON || '../tts-voice-test/.venv/bin/python'
  execFileSync(python,['-B','-c',`
import os, runpy, sys, shutil
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import numpy as np, soundfile as sf
os.environ.pop("WEREWOLF_TTS_MODEL", None)
os.environ["WEREWOLF_TTS_TEMPO"]="1"
root=Path(sys.argv[1])
m=runpy.run_path("server/scripts/build-natural-voices.py")
t=m["tts"]
voices=root/"voices"
clips=root/"audio"
voices.mkdir()
clips.mkdir()
manifest=clips/"judge-manifest.json"
shutil.copyfile(m["JUDGE_DIR"]/manifest.name,manifest)
shutil.copyfile(t.VOICE_DIR/"manifest.json",voices/"manifest.json")
t.VOICE_DIR=voices
for item in t.voice_manifest():
    sf.write(voices/item["file"],np.tile([.1,-.1],22050),44100)
def snapshot(folder):
    return {p.name:(p.stat().st_ino,p.stat().st_mtime_ns,p.read_bytes()) for p in folder.iterdir()}
original=snapshot(voices)
judge=t.ROSTER["judgeVoice"]
class Model:
    sample_rate=24000
    model_type="qwen3_tts"
    def generate(self, **kw):
        assert kw["lang_code"]=="chinese" and kw["ref_text"]==t.REFERENCES[judge]["ref_text"]
        assert len(kw["ref_audio"])==self.sample_rate
        yield SimpleNamespace(sample_rate=self.sample_rate,audio=np.tile([.2,-.2],24000))
mx=SimpleNamespace(array=np.array)
modules={"mlx":SimpleNamespace(core=mx),"mlx.core":mx,"mlx_audio.tts.models.bailingmm.bailingmm":None}
main=m["main"]
with patch.dict(sys.modules,modules),patch.dict(main.__globals__,JUDGE_DIR=clips), \\
     patch.object(t,"load",return_value=(Model(),"测试设备")):
    for args,expected in [([],"mlx-community/Qwen3-TTS-12Hz-1.7B-Base-8bit"),
                          (["--model","测试/Qwen3-TTS"],"测试/Qwen3-TTS")]:
        sys.argv=["生成旁白","--judge-only",*args]
        with patch.object(t,"synthesize",wraps=t.synthesize) as synth:
            main()
            assert synth.call_count==13
        entries=m["read_json"](manifest)
        assert len(entries)==len(list(clips.glob("judge-*.wav")))==13
        for entry in entries:
            info=sf.info(clips/entry["file"])
            assert info.samplerate==entry["sampleRate"]==24000
            assert entry["duration"]==info.frames/24000
            assert entry["model"]==expected and entry["voice"]==judge
        assert snapshot(voices)==original
    before=snapshot(clips)
    synth=t.synthesize
    def fail(model,**kwargs):
        if kwargs["file"]=="13-0.wav": raise RuntimeError("末条失败")
        return synth(model,**kwargs)
    with patch.object(t,"synthesize",fail):
        try: main()
        except RuntimeError as error: assert str(error)=="末条失败"
        else: raise AssertionError("误发布不完整旁白")
    assert snapshot(clips)==before and snapshot(voices)==original
    sys.argv=["生成声纹","--rebuild-anchors"]
    with patch.dict(main.__globals__,build=lambda *args:None):
        main()
        assert t.MODEL=="mlx-community/Ming-3.0-tts-0.5B-bf16"
`,dir])
})
