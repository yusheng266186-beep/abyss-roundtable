import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { commandData, publicMeta } from '../../cloud/scf-gateway/contract.js'
import { ids, preset, visibleSpeech } from '../../web/js/protocol.js'
import { rateMatch, resolveReplayRatings } from '../../web/js/scoring.js'
import { seriesPanel } from '../../web/js/panels.js'
import { ReplayDirector } from '../../web/js/replay-director.js'
import { mountLake } from '../../web/js/salt-lake-gl.js'
import { createRouter, seatRoutes, auditExecution } from '../cli/router.js'
import { extractCodeBuddyMeta, invokeCLI } from '../cli/common.js'
import { GameEngine } from '../game-engine.js'
import { DirectorPace } from '../director-pace.js'
import { createApp } from '../index.js'
import { compilePrompts, compileSessionPrompts, SESSION_SCHEMA } from '../prompts.js'
import { decide, qualityGate } from '../quality-gate.js'
import { createReplayStore, publishable } from '../recorder.js'
import { createSeriesStore } from '../series-store.js'
import { auditMatch } from '../match-audit.js'
import { memoryBudget } from '../model-memory.js'
import { createCloudBridge, syncCatalogToCloud } from '../cloud-bridge.js'

async function temporary(t) {
  const root = await mkdtemp(join(tmpdir(), 'arena-hardening-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}
const pace = () => new DirectorPace({ mode: 'auto', measure: () => 0 })
const speech = text => ({ action: '发言', text })
const pass = { action: '过' }
const answer = choice => ({ choice, tags: ['留意'], monologue: '', voice_emotion: '中性' })
const speechTurn = kind => ({ seat: 1, id: '本轮', kind, choices: [pass, { action: '发言' }] })
const context = kind => ({ public: { config: preset(12), day: 1, seats: [], ballots: [], history: [] },
  private: { role: '平民', decisions: [], potions: { heal: true } }, turn: speechTurn(kind) })
const fastFailure = () => { throw Object.assign(Error('主路由不可用'), { code: 'AUTH' }) }

test('六类发言拒绝标点、符号、隐藏字符与混合语气标签，密谋水话可润色，过可锁定', () => {
  for (const kind of ['speak', 'last', 'pk', 'campaign', 'focus', 'plot']) {
    const turn = speechTurn(kind)
    for (const text of [', ', '，。！？……', '[Sigh]…\u2060', '[Uh\u200bm]★', '🐺']) {
      assert.equal(visibleSpeech(text), false)
      assert.equal(qualityGate(turn, answer(speech(text))).validationCode, 'EMPTY_SPEECH')
    }
    for (const text of ['信', '9', '[Sigh] 〇', 'A']) assert.ok(visibleSpeech(text))
    assert.deepEqual(qualityGate(turn, answer(pass)).choice, pass)
  }
  assert.ok(qualityGate(speechTurn('plot'), answer(speech('随便。'))).rewrite)
})

test('静默答卷允许缺省和错填情绪，发言仍按正式契约验卷', () => {
  for (const kind of ['vote','knife','guard','check','medicine','run','stay','elect','shot','transfer','invite','focus']) {
    const choice = { action: kind === 'focus' ? '过' : '弃票' }
    for (const value of [undefined, '错填', null]) {
      const data = answer(choice)
      if (value === undefined) delete data.voice_emotion
      else data.voice_emotion = value
      const result = qualityGate({ kind, choices: [choice] }, data, { schema: SESSION_SCHEMA })
      assert.equal(result.voice_emotion, '中性')
      data.choice = speech('我怀疑1号')
      assert.equal(qualityGate(speechTurn('speak'), data, { schema: SESSION_SCHEMA }).validationCode, 'INVALID_SCHEMA')
    }
  }
})

test('润色只能保留明确座号集合，拒绝增删和替换，允许重排及全角座号', async () => {
  const draft = '作为AI我怀疑1号和12号'
  for (const edit of ['怀疑1号', '1号和2号', '怀疑1号、12号和3号', '我怀疑１２ 号和1号']) {
    const original = await decide(context('speak'), async () => ({ data: answer(speech(draft)) }),
      { polish: async () => ({ data: answer(speech(edit)) }) })
    assert.equal(original.choice.text, edit.includes('１２') ? edit : draft)
  }
})

test('两次非空非法回复只保留原游标，第三次从零重建，兜底与主动放弃可区分', async t => {
  const seen = []
  const replies = [{}, answer({ action: '投', target: 77 }), answer(pass), null, answer(speech(', ')), {}]
  const engine = new GameEngine({ pace: pace(), memory: false, voice: false, invoke: async (_, req) => {
    seen.push([req.session.sessionId, req.session.cursor?.lastTurnId])
    return { data: replies.shift(), sessionId: '候选' + seen.length, actualProvider: 'agy',
      actualModel: 'gemini-4-neon-high', effectiveEffort: 'high', durationMs: 18 }
  } })
  t.after(() => engine.stop())
  const entry = await engine.ensureSeatSession(1)
  Object.assign(entry, { sessionId: '上轮', cursor: { lastTurnId: '旧游标' } })
  await engine.ask('speak', [1])
  assert.deepEqual(seen, [['上轮','旧游标'],['上轮','旧游标'],[null,undefined]])
  assert.equal(entry.sessionId, '候选3')
  assert.ok(entry.cursor.lastTurnId)
  await engine.ask('speak', [1])
  assert.equal(entry.sessionId, null)
  assert.equal(entry.cursor, null)
  assert.equal(seen[4][0], null)
  const [good, bad] = engine.s.decisions
  assert.deepEqual([good.gateFallback, bad.gateFallback], [false,true])
  assert.deepEqual(good.executions.map(x => x.validationCode), ['INVALID_SCHEMA','INVALID_CHOICE','OK'])
  assert.equal(good.executions[2].sessionMode, 'rebuilt')
  assert.deepEqual(bad.executions.map(x => x.validationCode), ['EMPTY_PAYLOAD','EMPTY_SPEECH','GATE_FALLBACK'])
  assert.deepEqual(bad.executions.map(x => x.attempt), [1,2,3])
})

test('未回报线程不能认定续话，厂商回报与请求分列，审计只收白名单计数', async () => {
  const model = 'kimi-k3.2-flash'
  const raw = JSON.stringify({ type: 'result', model, reasoning_effort: 'medium',
    structured_output: answer(pass), usage: { cache_read_input_tokens: 42, input_tokens: 80, output_tokens: 10,
      raw:'禁止落盘', other:{slotLabel:'禁止落盘'} } })
  const router = createRouter({ executors: { codebuddy: req => invokeCLI('codebuddy', req,
    async () => ({ raw, ...extractCodeBuddyMeta(raw) })) } })
  const request = { persistSession: true, session: { sessionId: '禁止落盘', model, provider: 'codebuddy' } }
  const reply = await router.invoke(7, request)
  assert.equal(reply.sessionId, undefined)
  const record = auditExecution(reply, request, 1, 'OK')
  assert.deepEqual([record.sessionMode,record.resumeRequested,record.resumeConfirmed], ['stateless',true,false])
  assert.deepEqual([record.requestedModel,record.reportedModel,record.requestedEffort,record.reportedEffort],
    [model,model,'high','medium'])
  assert.deepEqual(record.usage, { inputTokens: 80, cachedTokens: 42, outputTokens: 10 })
  assert.ok(Number.isInteger(record.durationMs))
  assert.doesNotMatch(JSON.stringify(record), /禁止落盘|slotLabel|sessionId|cwd|raw/)
  const changed = createRouter({ executors: { codebuddy: async () => ({data:{},sessionId:'陌生线程'}) } })
  const unknown = await changed.invoke(7, request)
  assert.equal(unknown.sessionId, undefined)
  assert.deepEqual([unknown.sessionMode,unknown.resumeRequested,unknown.resumeConfirmed], ['stateless',true,false])
  for (const [mode, fail] of [['resumed',false],['rebuilt',true]]) {
    const route = createRouter({ executors: { codebuddy: async req => {
      if (fail && req.sessionId) throw Error('旧会话失效')
      return { data: {}, sessionId: req.sessionId ?? '新会话' }
    } } })
    const step = auditExecution(await route.invoke(7, request), request, 1, 'OK')
    assert.deepEqual([step.sessionMode,step.resumeRequested,step.resumeConfirmed,step.reportedEffort], [mode,true,!fail,null])
  }
})

test('严格型号模式按规范型号放行热备，拒绝异型号计划和供应商错报', async () => {
  const seen = []
  const router = createRouter({ executors: { agy: async req => {
    seen.push(req.model)
    return fastFailure()
  }, codebuddy: fastFailure, doubao: async () => ({ data: {} }) } })
  for (const seatRoute of ['Gemini Neon','Gemini Helium','Gemini Hydrogen']) {
    await assert.rejects(router.invoke(2, { seatRoute, strictModelOnly: true }), AggregateError)
  }
  assert.deepEqual(seen, ['gemini-4-neon-high','gemini-helium-high','gemini-4-hydrogen-high'])
  const step = await router.invoke(7, { strictModelOnly: true })
  assert.ok(step.fallbackUsed && !step.crossModelSubstituted)
  const wrong = createRouter({ strictModelOnly: true, executors: { agy: async () => ({ data: {}, reportedModel: 'other' }) } })
  await assert.rejects(wrong.invoke(2, {}), AggregateError)
})

test('严格模式主备不可用时挂起，人工重试不消耗非法答卷次数', async t => {
  const called = Promise.withResolvers()
  let calls = 0
  const engine = new GameEngine({ strictModelOnly: true, persistentSession: false, pace: pace(), voice: false,
    invoke: async (_, req) => {
      assert.equal(req.strictModelOnly, true)
      if (++calls === 1) {
        called.resolve()
        return { data: answer(pass), crossModelSubstituted: true }
      }
      return { data: answer(pass) }
    } })
  t.after(() => engine.stop())
  const pending = engine.ask('speak', [1])
  await called.promise
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(engine.fault && !engine.s.decisions.length)
  assert.ok(engine.retry())
  await pending
  assert.equal(engine.s.decisions[0].gateFallback, false)
  assert.equal(calls, 2)
})

test('同一厂商兼任其他席热备时，实际路由也严格串行', async () => {
  let active = 0, peak = 0
  const router = createRouter({strictModelOnly:true,executors:{
    'codebuddy-intl':fastFailure,
    codebuddy:async () => {
      peak = Math.max(peak, ++active)
      await new Promise(resolve => setImmediate(resolve))
      active--
      return {data:answer(pass)}
    }
  }})
  const [direct,backup] = await Promise.all([router.invoke(7,{}),router.invoke(5,{})])
  assert.equal(peak,1)
  assert.ok(!direct.fallbackUsed && backup.fallbackUsed && !backup.crossModelSubstituted)
})

test('被拒的润色保留初稿、游标与原线程，执行记录区分润色和兜底', async t => {
  const draft = '作为AI我怀疑三号'
  const engine = new GameEngine({pace:pace(),voice:false,memory:false,invoke:async (_, req) => ({
    data:answer(speech(req.polish ? '我怀疑4号' : draft)),sessionId:req.polish ? '错误线程' : '已锁定',
    actualModel:'qwen4-max',actualProvider:'codebuddy'
  })})
  t.after(()=>engine.stop())
  await engine.ask('speak',[1])
  assert.equal(engine.seatSessions.get(1).sessionId,'已锁定')
  const [decision] = engine.s.decisions
  assert.equal(decision.choice.text,draft)
  assert.equal(decision.gateFallback,false)
  assert.deepEqual(decision.executions.map(step=>[step.validationCode,!!step.polish]),[['OK',false],['INVALID_CHOICE',true]])
})

test('严格迷雾从第三天起逐日重建，同日可续话，默认会话保留连续记忆', async t => {
  for (const strictFog of [false, true]) {
    const log = []
    const engine = new GameEngine({ strictFog, voice: false, memory: false, pace: pace(), invoke: async (_, req) => {
      log.push(req)
      return { data: answer(pass), sessionId: '线程' + log.length, provider: 'agy' }
    } })
    t.after(() => engine.stop())
    engine.s.history.push({ day: 1, speaker: 2, title: '发言', line: '我认为有必要再对比一下大家昨天提到的投票意向和实际票型，原话尾部。' })
    for (const day of [1,2,3,3,4]) {
      engine.s.day = day
      await engine.ask('speak', [1])
    }
    assert.deepEqual(log.map(req => req.session.sessionId), strictFog
      ? [null,'线程1',null,'线程3',null] : [null,'线程1','线程2','线程3','线程4'])
    assert.equal(log[2].userPrompt.includes('原话尾部'), !strictFog)
    assert.equal(log[2].systemPrompt.includes('自然模糊'), strictFog)
    assert.equal(log[2].resumePrompt.userPrompt.includes('原话尾部'), false)
    assert.ok(engine.s.history[0].line.includes('原话尾部'))
  }
})

test('报名、竞选、用毒与开枪提示同时覆盖首轮、续话和无状态入口', () => {
  for (const kind of ['run','campaign','medicine','shot']) {
    const ctx = context(kind)
    const full = compilePrompts(ctx), session = compileSessionPrompts(ctx)
    for (const prompt of [full,session,session.resumePrompt]) {
      assert.match(prompt.systemPrompt, /仅允许使用平台内置结构化输出接口交卷，严禁调用其他外部工具或读取文件/)
      assert.match(prompt.systemPrompt, /别重复套话/)
      assert.match(prompt.systemPrompt + prompt.userPrompt, ['run','campaign'].includes(kind)
        ? /留选会失去本次选举投票权，退出后可投票.*警长无夜间查验能力，警徽无法证明身份/
        : /裁判硬事实与玩家指认.*反向证据.*误杀神职/)
    }
  }
})

test('五个厂商即使同类席位相邻也能同时起跑，各自串行，屏障前不亮票', async t => {
  const release = Promise.withResolvers(), ready = Promise.withResolvers()
  const active = new Set(), events = [], frames = []
  const engine = new GameEngine({ config: preset(12), persistentSession: false, voice: false, pace: pace(),
    onFrame: (view, f) => { if (view === 'public') frames.push(f) },
    invoke: async (id, req) => {
      const { provider, model } = seatRoutes(req.seatRoute).primary
      events.push({ id, provider, overlap: active.has(provider) })
      active.add(provider)
      if (active.size === 5) ready.resolve()
      await release.promise
      active.delete(provider)
      return { data: answer({ action:'弃票' }), actualProvider: provider, actualModel: model }
    } })
  t.after(() => engine.stop())
  engine.config.seats = preset(12).seats
  const job = engine.vote('vote')
  await ready.promise
  assert.deepEqual(events.map(e => e.id), [1,2,5,7,12])
  assert.equal(frames.at(-1).phase, 'waiting')
  assert.equal(frames.at(-1).ballots.length, 0)
  release.resolve()
  await job
  assert.equal(events.length, 12)
  assert.ok(events.every(e => !e.overlap))
  assert.equal(frames.at(-1).ballots[0].votes.length, 12)
})

test('十二席正式落盘自动复读双轨、音频和复盘，审计细节不入帧，异常不进合集和经验库', async t => {
  const root = await temporary(t)
  let invalid = false
  const settings = []
  const wav = await readFile(new URL('../../web/assets/audio/judge-night.wav', import.meta.url))
  const sampleRate = wav.readUInt32LE(24)
  const app = createApp({ replayRoot: root, memoryRoot: join(root, 'memory'), measure: () => 0,
    ttsClient: { async synthesize(_, { outputPath }) {
      await writeFile(outputPath, wav)
      return { ok: true, sampleRate, duration: (wav.length-44)/(sampleRate*2), cues: [[0,'发言']] }
    } },
    invoke: async (id, req) => {
      settings.push(req.strictModelOnly)
      const review = req.jsonSchema.properties.lessons
      const choice = !review && JSON.parse(req.userPrompt.split('本次可做\n')[1].split('\n\n')[0]).choices[0]
      const data = review ? { speech:'我会再听一轮', reflection:'核对每轮投票', lessons:['先听理由'], voice_emotion:'中性' }
        : invalid && id === 1 ? {} : answer(choice)
      const { provider, model } = seatRoutes(req.seatRoute).primary
      return { data, actualProvider:provider, actualModel:model, provider, model, effectiveEffort:'high', durationMs:7,
        sessionId:'内部线程', raw:'内部原始输出', cwd:'内部目录', slotLabel:'内部账号',
        usage:{input_tokens:300,cached_input_tokens:120,output_tokens:44,trace:'内部追踪'} }
    } })
  t.after(() => app.close())
  for (const key of ['strictFog','strictModelOnly']) {
    assert.throws(() => commandData({type:'start',[key]:1}), RangeError)
    await assert.rejects(app.start({ [key]:'true' }))
  }
  const options = commandData({ type:'start',config:preset(12),pace:'auto',voiceMode:'realtime',blindStart:true,strictFog:true,strictModelOnly:true })
  const {game} = await app.start(options)
  await app.getActive().done
  const {meta,frames} = await app.store.loadReplay(game)
  assert.ok(settings.length && settings.every(Boolean))
  assert.ok(publicMeta(meta).strictModelOnly && publicMeta(meta).strictFog)
  assert.equal(meta.classification, 'official')
  assert.equal(meta.audit.status, 'accepted', JSON.stringify(meta.audit.issues.slice(0,3)))
  assert.equal(meta.audit.checks.seats, 12)
  assert.equal(meta.audioFiles.length, meta.audioCount)
  assert.equal(meta.directorAudioCount, meta.audit.checks.directorAudio)
  assert.ok(meta.directorAudioCount > 0 && meta.audit.checks.postgameRate === 1)
  const records = await app.store.loadDecisions(game)
  assert.ok(records.every(d => d.gateFallback === false && d.executions.length))
  assert.doesNotMatch(JSON.stringify(records), /内部|sessionId|slotLabel|cwd|raw|trace/)
  assert.deepEqual(records[0].executions[0].usage, {inputTokens:300,cachedTokens:120,outputTokens:44})
  for (const view of ['public','director']) {
    const { frames } = await app.store.loadReplay(game, view)
    assert.doesNotMatch(JSON.stringify(frames), /内部|gateFallback|sessionMode|durationMs|requestedModel|validationCode|usage/)
    const calls = Object.values(frames.at(-1).finale.executions).flat()
    assert.equal(calls.length, meta.audit.checks.executions)
    assert.deepEqual(Object.keys(calls[0]).sort(), ['actualModel','actualProvider','crossModelSubstituted','day','effectiveEffort','fallbackUsed','kind'])
  }
  const manifest = {id:'full',title:'十二席',gameIds:[game],createdAt:meta.createdAt}
  await app.seriesStore.saveSeries(manifest)
  const detail = await app.seriesStore.loadSeries('full')
  assert.equal(detail.overview.totalDirectorAudio, meta.directorAudioCount)
  assert.ok(seriesPanel(detail).includes('导演夜间原声 '+meta.directorAudioCount+' 段，合计 '+(meta.audioCount+meta.directorAudioCount)+' 段'))
  const memory = app.modelMemory.listAllMemory()
  assert.equal(Object.keys(memory).length,12)
  invalid = true
  const next = await app.start(options)
  await app.getActive().done
  const { meta:failed } = await app.store.loadReplay(next.game)
  assert.equal(failed.audit.status, 'needs_review')
  assert.ok(failed.audit.checks.gateFallback > 0)
  assert.equal(publishable(failed), false)
  assert.deepEqual(memory,app.modelMemory.listAllMemory())
  await app.seriesStore.saveSeries({...manifest,gameIds:[next.game]})
  assert.equal(await app.seriesStore.loadSeries('full'), null)

  // 全部故障只注入临时录像副本和本次读取的内存对象。
  await rm(app.store.resolveAudioPath(game, meta.audioFiles[0]))
  const director = await app.store.loadReplay(game,'director')
  const privateFile = director.frames.find(f=>f.observer.audio).observer.audio.split('/').at(-1)
  await writeFile(app.store.resolveAudioPath(game,privateFile),Buffer.alloc(44))
  frames.at(-1).postgame.pop()
  records[0].executions[0].crossModelSubstituted = true
  records[1].choice = speech(', ')
  const audit = await auditMatch({ ...app.store, loadReplay:async (_,v)=>v==='public'?{meta,frames}:director,
    loadDecisions:async()=>records },game)
  assert.equal(audit.status,'needs_review')
  assert.equal(audit.checks.invalidAudio,2)
  assert.equal(audit.checks.postgame,11)
  assert.equal(audit.checks.crossModelSubstituted,1)
  assert.equal(audit.checks.emptySemanticSpeech,1)
  assert.equal(audit.checks.tracksConsistent,false)
  assert.ok(audit.issues.some(issue=>issue.code==='EXECUTION_MISMATCH'))

  invalid = false
  const voiced = Promise.withResolvers()
  app.observe({ started(){}, frame(){}, ended(){}, voiced: voiced.resolve })
  const deferred = await app.start({ ...options, voiceMode:'deferred' })
  await app.getActive().done
  assert.equal(app.getActive().recorder.meta.audit.status,'needs_review')
  assert.deepEqual(memory,app.modelMemory.listAllMemory())
  assert.equal(await voiced.promise,deferred.game)
  const result = await app.store.loadReplay(deferred.game)
  assert.equal(result.meta.voiceStatus,'ready')
  assert.equal(result.meta.audit.status,'accepted')
  assert.deepEqual(result.meta.audit,await auditMatch(app.store,deferred.game))
  assert.ok(publishable(result.meta))
  assert.ok(Object.values(app.modelMemory.listAllMemory()).every(row=>row.games===2))
})

test('归档与中断录像保留本机，增量及全量同步均撤下异常局并隐藏残缺合集', async t => {
  const store = createReplayStore(await temporary(t))
  const series = createSeriesStore(store)
  const rec = await store.start({game:'archive',config:preset(5),classification:'archived'})
  await rec.finish('ended')
  const interrupted = await store.start({game:'interrupted',config:preset(5)})
  await interrupted.finish('stopped')
  assert.equal(interrupted.meta.classification,'interrupted')
  assert.ok(publishable({status:'ended'}))
  assert.equal((await store.listReplays()).length,2)
  await series.saveSeries({id:'removed',title:'隔离',createdAt:rec.meta.createdAt,gameIds:['archive']})
  assert.equal(await series.loadSeries('removed'),null)
  const key = 'arena/catalog/replays.json', files = new Map()
  const cos = {listObjects:async()=>[],getJson:async k=>files.get(k),putJson:async(k,v)=>files.set(k,v)}
  for (const onlyGame of ['other',undefined]) {
    files.set(key,[{game:'archive',status:'ended'}])
    const result = await syncCatalogToCloud({cos,replayStore:store,seriesStore:series,onlyGame})
    assert.deepEqual(files.get(key),[])
    assert.equal(result.games,0)
  }
})

test('记忆容量按紧凑 JSON 统计字符、字节、累计参赛与去重局数，全程不改输入', () => {
  const data = {甲:{games:2,rounds:[{game:'a'},{game:'b'}],lessons:['先听🐺']},乙:{games:1,rounds:[{game:'a'}]}}
  const before = JSON.stringify(data)
  const {models,total} = memoryBudget(data)
  assert.equal(total.chars,[...before].length)
  assert.equal(total.bytes,Buffer.byteLength(before))
  assert.equal(total.games,3)
  assert.equal(total.distinctGames,2)
  assert.equal(models.甲.games,2)
  assert.equal(models.甲.bytes,Buffer.byteLength(JSON.stringify(data.甲)))
  assert.equal(JSON.stringify(data),before)
})

test('旧合集逐席分数、排名和十二席 v5 榜单保持基线，十局仅 M2 第126条待核', async t => {
  const store = createReplayStore('replays')
  const series = createSeriesStore(store)
  const digests = {
    'gpt9-evolution-10games':'806cbfc3d0e5e997f9f3a41fdb648eacff2c491e5602b25b06dccd4a1d75034b',
    'gpt9-hy41-evolution-10games':'2bc219ab5d6aadfca9292277843d58e618ad63f0ae4af4bbb99882339e4824b9',
    '12models-grand-brawl-10games':'0ecddf079192f9a06643316f75d3805df9c87eb8987b5fa2ef90c344f3658ef5'
  }
  for (const [id,digest] of Object.entries(digests)) {
    const detail = await series.loadSeries(id)
    if (!detail) {
      const manifest = JSON.parse(await readFile('replays/series/'+id+'.json'))
      const available = new Set((await store.listReplays()).map(m=>m.game))
      assert.ok(manifest.gameIds.some(game=>!available.has(game)),id+' 有完整实录却无法加载')
      t.diagnostic(id+' 当前副本未随附私有实录')
      continue
    }
    const {matches,leaderboard,meta,overview} = detail
    const actual = [id,matches.map(x=>x.ratingVersion),leaderboard.map(({rank,model,powerScore,scores})=>[rank,model,powerScore,scores])]
    assert.equal(createHash('sha256').update(JSON.stringify(actual)).digest('hex'),digest)
    if (id!=='12models-grand-brawl-10games') continue
    assert.match(meta.summary,/1,192 次最终决策 \/ 1,199 次模型执行/)
    assert.deepEqual([overview.totalAudio,overview.totalDirectorAudio],[692,200])
    const {frames} = await store.loadReplay(matches[8].gameId)
    const end = frames.at(-1)
    for (const v of [2,3,4]) assert.ok(rateMatch(end,v).seats[12].tags.includes('悍跳夺徽'))
    assert.ok(resolveReplayRatings(end).seats[12].tags.includes('狼人夺徽'))
    let decisions=0,executions=0
    for (const {matchNo,gameId} of matches) {
      const {ok,checks,issues} = await auditMatch(store,gameId)
      assert.equal(ok,matchNo!==2)
      assert.deepEqual(issues,matchNo===2?[{code:'EMPTY_SPEECH',decision:126,day:5,kind:'plot',seat:10}]:[])
      assert.equal(checks.gateFallbackUnknown,checks.decisions)
      assert.equal(checks.invalidAudio,0)
      decisions+=checks.decisions
      executions+=checks.executions
    }
    assert.deepEqual([decisions,executions],[1192,1199])
  }
})

test('语速未设置、自动与非法输入均自适应，合法固定系数仅在显式指定时生效', () => {
  execFileSync('python3',['-B','-c',`
import os
from server import tts_daemon as t
key = 'WEREWOLF_TTS_TEMPO'
for value in [None, 'auto', '', 'NaN', '-1', '0.1', '2', '文字']:
    if value is None:
        os.environ.pop(key, None)
    else:
        os.environ[key] = value
    assert t.adaptive_tempo(range(100), 6, '玩家', 100) == .72
    assert t.adaptive_tempo(range(200), 7, '玩家', 100) == 1
os.environ[key] = '0.90'
assert t.adaptive_tempo(range(200), 7, '玩家', 100) == .90
`])
})

test('云命令回执写入、删除分别故障时保留命令，进程内和重启后均幂等', async () => {
  const key='arena/control/commands/c1.json', ack='arena/control/acks/c1.json'
  const files = new Map([[key,{cmdId:'c1',createdAt:Date.now(),type:'control',action:'pause'}]])
  let writes=0, deletes=0, runs=0
  const cos = {
    listObjects:async dir=>[...files.keys()].filter(k=>k.startsWith(dir)),
    getJson:async k=>files.get(k),
    putJson:async(k,data)=>{
      if (k===ack && ++writes===1) throw Error('回执失败')
      files.set(k,data)
    },
    deleteObject:async k=>{
      assert.equal(files.get(ack)?.status,'ok')
      if (++deletes===1) throw Error('清理失败')
      files.delete(k)
    }
  }
  const app = { state:()=>({status:'running'}),control:async()=>{runs++} }
  const bridge=createCloudBridge({app,cos})
  await assert.rejects(bridge.poll(),/回执失败/)
  assert.ok(files.has(key) && !files.has(ack))
  await assert.rejects(bridge.poll(),/清理失败/)
  assert.ok(files.has(key) && files.has(ack))
  await createCloudBridge({app,cos}).poll()
  assert.equal(runs,1)
  assert.ok(!files.has(key))
})

test('后台体检跨多轮扫描仅执行一次，写回执前不删除', async () => {
  const key='arena/control/commands/probe.json', ack='arena/control/acks/probe.json'
  const files = new Map([[key,{cmdId:'probe',createdAt:Date.now(),type:'probe'}]])
  const hold=Promise.withResolvers()
  let runs=0
  const cos={listObjects:async()=>files.has(key)?[key]:[],getJson:async k=>files.get(k),
    putJson:async(k,v)=>files.set(k,v),deleteObject:async k=>files.delete(k)}
  const bridge=createCloudBridge({app:{state:()=>({status:'idle'})},cos,
    healthCheck:async()=>{runs++;return hold.promise}})
  await bridge.poll()
  await bridge.poll()
  assert.ok(files.has(key) && !files.has(ack))
  hold.resolve({})
  await bridge.flush()
  assert.equal(runs,1)
  assert.ok(files.has(ack) && !files.has(key))
})

test('预载当前幕及后六幕优先，窗口按半径去重且不改变播放位置，保留失败数及中止契约', async t => {
  const sequence=[], frames=ids(15).map(i=>({audio:'/voice/game/'+i+'-0.wav'}))
  t.mock.method(globalThis,'fetch',async path=>{
    sequence.push(path)
    return {ok:path!==frames[1].audio,blob:async()=>new Blob(['原声'])}
  })
  const director=new ReplayDirector(frames)
  const signal=new AbortController().signal
  director.seek(5)
  assert.equal(await director.preload(signal),1)
  assert.deepEqual(sequence,[...frames.slice(5,12),...frames.slice(0,5),...frames.slice(12)].map(f=>f.audio))
  const other=new ReplayDirector(frames)
  sequence.length=0
  assert.equal(await other.preloadWindow(4,2,signal),0)
  assert.deepEqual(sequence,[5,6,7,3,4].map(i=>frames[i-1].audio))
  assert.equal(other.index,0)
  assert.equal(await other.preload(signal),1)
  assert.equal(sequence.length,frames.length)
  await assert.rejects(other.preloadWindow(0,2,AbortSignal.abort()),{name:'AbortError'})
})

test('WebGL 丢失暂停绘制，重建着色器、贴图和 VAO，仅恢复一条循环并显示最新快照', async t => {
  const noop=()=>{}, events={}, loop=new Map(), sizes=new Map()
  let programs=0, textures=0, arrays=0, draws=0, serial=0
  const gl=new Proxy({drawingBufferWidth:1920,drawingBufferHeight:1080,LINK_STATUS:1,ACTIVE_UNIFORMS:2,
    getShaderParameter:()=>true,getProgramParameter:(_,what)=>what===1,getExtension:()=>null,
    createProgram:()=>++programs, createTexture:()=>++textures, createVertexArray:()=>++arrays,
    drawArrays:()=>draws++},{get:(o,k)=>o[k]??noop})
  const canvas={dataset:{},getContext:()=>gl,parentElement:{querySelectorAll:()=>[]},
    addEventListener:(name,fn)=>{events[name]=fn}}
  const mist={getContext:()=>new Proxy({canvas:mist},{get:(o,k)=>o[k]??noop})}
  const globals={innerWidth:1920,innerHeight:1080,devicePixelRatio:1,document:{hidden:false},addEventListener:noop,
    requestAnimationFrame:fn=>{loop.set(++serial,fn);return serial},cancelAnimationFrame:id=>loop.delete(id),
    Image:class {
      async decode() {
        const {width,height}=sizes.get(this.src)
        this.naturalWidth=width
        this.naturalHeight=height
      }
    }}
  for (const [k,v] of Object.entries(globals)) {
    const old=Object.getOwnPropertyDescriptor(globalThis,k)
    Object.defineProperty(globalThis,k,{value:v,configurable:true})
    t.after(()=>old?Object.defineProperty(globalThis,k,old):delete globalThis[k])
  }
  t.mock.method(globalThis,'fetch',async path=>{
    const rows=JSON.parse(await readFile('web/'+path,'utf8'))
    for (const item of rows) sizes.set(path.replace('manifest.json',item.file),item)
    return Response.json(rows)
  })
  const lake=await mountLake(canvas,mist,()=>0)
  function show(n) {
    const labels=ids(n).map(()=>({style:{setProperty:noop}}))
    lake.update({game:'恢复',phase:'ready',config:preset(n),alive:ids(n),day:1,ballots:[]},true,labels)
    return labels
  }
  show(5)
  const before=[programs,textures,arrays,draws]
  assert.ok(before.every(x=>x>0))
  let prevented=false
  events.webglcontextlost({preventDefault:()=>{prevented=true}})
  assert.ok(prevented && !loop.size)
  const latest=show(7)
  assert.equal(draws,before[3])
  events.webglcontextrestored()
  events.webglcontextrestored()
  assert.deepEqual([programs,textures,arrays],before.slice(0,3).map(n=>2*n))
  assert.equal(loop.size,1)
  assert.ok(draws>before[3] && latest.at(-1).style.left)
})
