import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { createApp } from '../index.js'
import { createReplayStore } from '../recorder.js'
import { createSeriesStore } from '../series-store.js'
import { roster } from '../cli/router.js'
import { COATS_BY_GENDER, connect, GPT_MODELS, preset, project, voiceGender } from '../../web/js/protocol.js'
import { rateMatch } from '../../web/js/scoring.js'
import { summarizeSeries } from '../../web/js/series.js'
import { finaleMvp, finaleRoster } from '../../web/js/charts.js'
import { Director } from '../../tests/fixtures/mock-director.js'
import { ReplayDirector } from '../../web/js/replay-director.js'
import { timeline, replaySteps, transport, roundButtons, previewStep, replayAudio } from '../../web/js/replay-transport.js'
import { audit } from '../../tests/fixtures/projection-audit.js'
import { idlePose, poseFor, readingMs, speechScript } from '../../web/js/stage.js'
import { displayMs } from '../director-pace.js'
import { entryMode, liveAddress, shareAddress, locks, clearAdmin, settings } from '../../web/js/controls.js'
import { hall, setupPanel, healthLamps, sessionPanel, replayCards, profile, report, logPanel, livePanel, memoryPanel,
  seriesCards, seriesPanel } from '../../web/js/panels.js'
import { modelFull } from '../../web/js/charts.js'
import { enhanceFonts } from '../../web/js/assets.js'

const origin = 'http://127.0.0.1:3900'
const config = preset(5)
const voice = await readFile(new URL('../../web/assets/audio/judge-night.wav', import.meta.url))
const secret = '这句话只留在心声轨道'
const providers = ['codex', 'agy', 'codebuddy', 'doubao']

function browser(t) {
  globalThis.location = new URL(origin)
  t.after(() => { delete globalThis.location })
}

test('引导码仅兑换一次，仅当前标签刷新恢复导演授权，干净入口和受限页零管理请求', async t => {
  browser(t)
  let replaced, navigation='navigate'
  const storage = new Map()
  globalThis.sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}
  t.after(()=>{delete globalThis.sessionStorage})
  t.mock.method(performance,'getEntriesByType',()=>[{type:navigation}])
  globalThis.history={replaceState(_,__,path){replaced=path}}
  t.after(()=>{delete globalThis.history})
  const probe = t.mock.method(globalThis, 'fetch', async (path,options) => {
    assert.equal(path, '/api/auth/bootstrap')
    assert.equal(replaced,'/')
    assert.equal(options.method,'POST')
    assert.deepEqual(JSON.parse(options.body),{bootstrapToken:'本机引导码'})
    return Response.json({csrfToken:'仅此页'})
  })
  const inspect = text => entryMode(new URLSearchParams(text))
  const links = { public: '/game/events?s=教室', seat: '/game/events?s=私屏', director: '/game/events?s=导演' }
  for (const key of ['public', 'seat']) {
    const link = new URL(shareAddress(origin, links, key))
    assert.deepEqual(await inspect(link.search), { stream: links[key] })
  }
  assert.equal((await inspect('?s=abc')).stream, '/game/events?s=abc')
  assert.ok((await inspect('?stream=')).stream)
  assert.deepEqual(await inspect('?debug=1'), {})
  assert.equal(probe.mock.callCount(), 0)
  assert.deepEqual(await inspect(''), {})
  assert.equal(probe.mock.callCount(),0)
  assert.deepEqual(await inspect('?boot=本机引导码'), { admin:true, csrfToken:'仅此页' })
  assert.equal(storage.size,1)
  navigation='reload'
  assert.deepEqual(await inspect(''), {admin:true,csrfToken:'仅此页'})
  const [key,value]=storage.entries().next().value
  assert.ok((await inspect('?s=私屏')).stream)
  assert.equal(storage.size,0)
  navigation='navigate'
  storage.set(key,value)
  assert.deepEqual(await inspect(''),{})
  assert.equal(storage.size,0)
  storage.set(key,value)
  clearAdmin()
  assert.equal(storage.size,0)
  assert.equal(probe.mock.callCount(),1)
  assert.equal(liveAddress({ links }), links.director)
  assert.equal(liveAddress({ links, blindStart: true }), links.public)
  assert.equal(liveAddress({ links, human: 1 }), links.public)
  assert.doesNotMatch(hall() + setupPanel(config, 0), /模拟剧场|高光与审计|离线演示|开启真实 AI 对局/)
  assert.match(hall(), /真实对局与录像/)
  assert.match(setupPanel(config,'random'),/data-value="random" aria-pressed="true"[^>]*>随机入席/)
  assert.match(setupPanel(config, 2, 'blind', { pace: 'manual', voice: true }), /手动步进.*自动演播[\s\S]*赛后配音.*实时配音.*纯字幕[\s\S]*开启真实 AI 对局/s)
})

test('同源连接继续返回本席提交函数，断流后排队的旧消息也不消费', async t => {
  browser(t)
  let source, closed = 0
  const original = globalThis.EventSource
  globalThis.EventSource = class {
    static CONNECTING = 0
    static CLOSED = 2
    readyState = 0
    constructor(url) { this.url = url; source = this }
    addEventListener(name,fn) { this[name]=fn }
    close() { closed++ }
  }
  t.after(() => {
    if (original) globalThis.EventSource = original
    else delete globalThis.EventSource
  })
  const seen = [], status = [], speeds=[]
  assert.throws(() => connect('https://elsewhere.invalid/game/events'), /同源/)
  const send = connect('/game/events?s=seat', f => seen.push(f.seq), message => status.push(message),pace=>speeds.push(pace))
  source.onopen()
  source.onerror()
  assert.deepEqual(status,['connecting','connected','reconnecting'])
  source.pace({data:JSON.stringify({speed:2,paused:true})})
  assert.deepEqual(speeds,[{speed:2,paused:true}])
  const receive = source.onmessage
  const emit = fields => receive({ data: JSON.stringify(fields) })
  emit({ game: '甲', version: 2, seq: 3 })
  for (const seq of [3, 2, '4', 4.1]) emit({ game: '甲', v: 2, seq })
  emit({ game: '甲', v: 3, seq: 4 })
  emit({ game: '乙', v: 2, seq: 1, seat: { id: 3, turn: { id: '回合' } } })
  const submit = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.href, origin + '/game/events?s=seat')
    assert.equal(options.method, 'POST')
    assert.deepEqual(JSON.parse(options.body), { v: 2, version: 2, game: '乙', seat: 3, turn: '回合',
      submissionId:'同次提交', choice: { action: '过' }, note: '本席私记' })
    return new Response(null, { status: 204 })
  })
  await send({ action: '过' }, '本席私记','同次提交')
  assert.equal(submit.mock.callCount(), 1)
  source.readyState=EventSource.CLOSED
  source.onerror()
  assert.equal(status.at(-1),'closed')
  send.close()
  source.pace({data:JSON.stringify({speed:1,paused:false})})
  assert.equal(speeds.length,1)
  assert.equal(closed, 0)
  const active=connect('/game/events?s=new',f=>seen.push(f.seq),message=>status.push(message))
  active.close()
  assert.equal(closed,1)
  const finished=connect('/game/events?s=last',f=>seen.push(f.seq),message=>status.push(message))
  source.closed()
  assert.equal(status.at(-1),'closed')
  finished.close()
  assert.equal(closed,2)
  emit({ game: '乙', v: 2, seq: 2 })
  emit({ game: '丙', v: 2, seq: 1 })
  assert.deepEqual(seen, [3, 1])
})

// 直接接入生产 HTTP 处理器，覆盖静态文件、流和正文，沙盒无须监听端口。
class Output extends EventEmitter {
  headers = {}
  chunks = []
  setHeader(key, value) { this.headers[key.toLowerCase()] = value }
  writeHead(status, headers) {
    this.status = status
    this.headersSent = true
    for (const [key, value] of Object.entries(headers || {})) this.setHeader(key, value)
    return this
  }
  write(data) { this.chunks.push(Buffer.from(data)); return true }
  end(data) {
    if (data) this.write(data)
    this.emit('close')
  }
  get bytes() { return Buffer.concat(this.chunks) }
  get json() { return JSON.parse(this.bytes) }
  get latest() {
    const packet=this.chunks.findLast(c=>c.toString().startsWith('id:'))
    return packet && JSON.parse(packet.toString().match(/^data: (.+)$/m)[1])
  }
}

async function invoke(id, { userPrompt, jsonSchema }) {
  if (jsonSchema.properties.lessons) return {data:null}
  const { kind, choices } = JSON.parse(userPrompt.split('本次可做\n')[1].split('\n\n')[0])
  const choice = kind === 'speak' ? { action: '发言', text: id + '号想听一听今天的投票理由。' } : choices[0]
  return { data: { choice, monologue: secret } }
}

async function theatre(t, overrides = {}) {
  const replayRoot = await mkdtemp(join(tmpdir(), 'salt-stage3-'))
  const app = createApp({ bootstrapToken:'boot', replayRoot, memoryRoot:join(replayRoot,'memory'), invoke, measure: () => 0,
    ttsClient: {
      health: async () => ({ ok: true, ready: true, device: '测试设备', queueLength: 2 }),
      async synthesize({ text, segments }, { outputPath }) {
        text ??= segments.map(part=>part.text).join('')
        await writeFile(outputPath, voice)
        return { ok: true, cues: [[0, text]], duration: 1 }
      }
    },
    healthCheck: async ({ activeProbe }) => Object.fromEntries(providers.map(key => [key,
      { executable: true, authMarker: true, probe: activeProbe || undefined,
        pool: key === 'codex' ? { script: true, available: 2, slots: 3, busy: true } : undefined }])),
    ...overrides })
  t.after(async () => {
    try { await app.close() } finally { await rm(replayRoot, { recursive: true, force: true }) }
  })
  let cookie, csrfToken
  async function request(url, data, { method = data ? 'POST' : 'GET', referer = origin + '/', host = '127.0.0.1', replayKey } = {}) {
    const req = Readable.from(data ? [JSON.stringify(data)] : [])
    const socket = { remoteAddress: '127.0.0.1', server: { address: () => ({ address: host, port: 3900 }) } }
    const headers = { host: '127.0.0.1:3900', cookie, 'x-admin-session':csrfToken, 'x-replay-session':replayKey, origin, referer, 'content-type': 'application/json' }
    const response = new Output()
    await app(Object.assign(req, { url, headers, method, socket }), response)
    return response
  }
  assert.equal((await request('/api/session')).status, 403)
  assert.equal((await request('/')).status,200)
  const entry = await request('/?boot=boot')
  assert.equal(entry.status, 200)
  assert.match(entry.bytes.toString(), /js\/main.js/)
  const login = await request('/api/auth/bootstrap',{bootstrapToken:'boot'})
  assert.match(login.headers['set-cookie'], /^arena_admin=.+; Path=\/api; HttpOnly; SameSite=Strict$/)
  cookie = login.headers['set-cookie'].split(';')[0]
  assert.equal((await request('/api/session')).status,403)
  csrfToken = login.json.csrfToken
  assert.equal((await request('/api/session')).json.admin, true)
  const api = (path, data, options) => request('/api/' + path, data, options)
  const control = (action, speed) => api('director/control', { action, speed })
  return { app, replayRoot, request, api, control }
}

test('本地只从正式素材目录提供六首配乐，整段读取使用音频类型',async t=>{
  const {request}=await theatre(t)
  const {scenes}=(await request('/assets/audio/bgm-manifest.json')).json
  for (const {path,bytes} of Object.values(scenes)) {
    const res=await request('/'+path)
    assert.equal(res.status,200,path)
    assert.equal(res.headers['content-type'],'audio/mp4')
    assert.equal(res.bytes.length,bytes)
    assert.equal(res.bytes.toString('ascii',4,8),'ftyp')
  }
  for (const path of ['/assets/audio/bgm-day.mp3','/assets/other/bgm-day.m4a','/tests/bgm-day.m4a'])
    assert.equal((await request(path)).status,404,path)
})

test('根路径管理全链路、主动体检、盲猜未透视接管、双屏权限与终止归档', async t => {
  browser(t)
  const { app, api, request, control } = await theatre(t)
  assert.deepEqual((await request('/cloud-config.json')).json,{})
  const idle = (await api('state')).json
  assert.equal(idle.status, 'idle')
  assert.deepEqual(idle.lanOrigins, [])
  const lan = { host: '0.0.0.0' }
  const health = (await api('health/probe', {}, lan)).json
  assert.deepEqual(health.lanOrigins, (await api('state', null, lan)).json.lanOrigins)
  for (const url of health.lanOrigins) assert.match(url, /^http:\/\/(?!127\.)(?:\d+\.){3}\d+:3900$/)
  assert.equal(Object.keys(health.cli).length, 4)
  const lamps = healthLamps(health)
  assert.equal(lamps.match(/探活通过/g).length, 4)
  assert.match(lamps, /2 \/ 3 · 锁占用/)
  assert.match(lamps, /测试设备 · 队列 2/)
  const launch = await api('games', { config, human: 0, blindStart: true, pace: 'manual', speed: 1, voice: false })
  assert.equal(launch.status, 201)
  const { links, game } = launch.json
  const screen = await request(liveAddress(launch.json))
  assert.equal(screen.latest.phase, 'night')
  assert.ok(!screen.latest.observer)
  assert.equal((await control('speed', 2)).json.pace.speed, 2)
  const state = (await api('state')).json
  assert.ok(state.canTakeover && !state.directorPeeked)
  assert.match(profile(project(screen.latest), 1, state.canTakeover), /接管此席亲自玩/)
  const join = (await api('takeover', { seat: 1 })).json
  assert.ok(join.links.seat && !join.links.director && !join.canTakeover)
  assert.equal((await request(links.director)).status, 403)
  assert.equal((await api('takeover', { seat: 2 })).status, 409)
  assert.equal((await request(join.links.seat)).latest.seat.id, 1)
  const html = sessionPanel(join, true, origin)
  assert.match(html, /独立设备打开，勿投大屏/)
  assert.ok(!html.includes(join.links.seat))
  assert.equal((await api('replays/' + game + '?view=director')).status, 403)
  const rows = (await api('replays')).json
  assert.equal(rows[0].frames.director, undefined)
  assert.doesNotMatch(replayCards(rows), /全知回放/)
  assert.equal((await api('replays/' + game + '?view=public')).status, 200)
  for (const referer of [shareAddress(origin, join.links, 'public'), shareAddress(origin, join.links, 'seat'), origin + '/?s=abc']) {
    assert.equal((await request(referer.slice(origin.length))).headers['set-cookie'], undefined)
    for (const [path, data, method] of [['session'], ['state'], ['health?active=1'], ['games', { config }],
      ['director/control', { action: 'stop' }], ['takeover', { seat: 3 }], ['replays'], ['replays/' + game],
      ['replays/' + game + '?view=director'], ['replays/' + game, null, 'DELETE']]) {
      assert.equal((await api(path, data, { method, referer })).status, 403, path)
    }
  }
  assert.equal(app.state().game, game)
  assert.equal((await control('pause')).json.pace.paused, true)
  assert.equal((await control('stop')).json.status, 'stopped')
  const archive = (await api('replays/' + game + '?view=director')).json
  assert.equal(archive.meta.hasHuman, true)
  assert.ok(archive.frames.every(f => !f.seat))
  assert.equal((await api('replays/' + game, null, { method: 'DELETE' })).status, 204)
  assert.deepEqual((await api('replays')).json, [])
})

test('故障留在原回合，盲猜只见脱敏徽章，重试后自动演播至终局', async t => {
  let failed = false
  const { app, api, control } = await theatre(t, { invoke: (...args) => {
    if (!failed) { failed = true; throw Error('狼队内部故障') }
    return invoke(...args)
  } })
  await api('games', { config, blindStart: true, voice: false })
  await control('step')
  for (let i = 0; i < 100 && !app.state().fault; i++) await wait(2)
  const state = (await api('state')).json
  assert.equal(state.fault.retryable, true)
  assert.doesNotMatch(JSON.stringify(state), /狼队内部故障/)
  browser(t)
  assert.match(sessionPanel(state, true, origin), /断点重试/)
  assert.equal((await control('retry')).status, 200)
  assert.equal((await control('auto')).json.pace.mode, 'auto')
  await app.getActive().done
  assert.equal(app.state().status, 'ended')
})

test('开局接口拒绝声影冲突，旧配置入局后真人共屏、私屏和档案使用同一套背影', async t => {
  const { api, request, control } = await theatre(t)
  const seats = preset(12).seats.map(({ id, model, voice }) => ({ id, model, voice }))
  for (const extra of [{ gender: 'female' }, { coat: 2 }]) {
    const res = await api('games', { config: { seats: [{ ...seats[0], ...extra }] }, voice: false })
    assert.equal(res.status, 400)
  }
  const launch = await api('games', { config: { n: 12, seats }, human: 'random', voice: false })
  assert.equal(launch.status, 201)
  const { human, links } = launch.json
  const shared = project((await request(links.public)).latest, true)
  const personal = project((await request(links.seat)).latest, true, true)
  assert.equal(personal.seat.id, human)
  assert.deepEqual(shared.config.seats, personal.config.seats)
  assert.equal(new Set(shared.config.seats.map(s => s.voice)).size, 12)
  for (const { id, gender, voice, coat } of shared.config.seats) {
    assert.equal(gender, voiceGender(voice))
    assert.ok(COATS_BY_GENDER[gender].includes(coat))
    for (const view of [shared, personal]) {
      assert.equal(view.phase, 'night')
      assert.deepEqual(poseFor(view, id), { asset: 'coat-' + coat, mirror: 0, active: false })
      assert.ok(profile(view, id).includes('assets/art/coat-' + coat + '.webp'))
    }
  }
  await control('stop')
})

test('真实裁判双轨落盘后装入录像，断网逐幕定位、读取 WAV、查卷与终局复盘', async t => {
  const { app, api, request, replayRoot, control } = await theatre(t)
  const launch = (await api('games', { config, voiceMode: 'realtime' })).json
  const stream = await request(liveAddress(launch))
  for (let i=0;i<100 && !stream.latest;i++) await wait(2)
  assert.ok(stream.latest.observer)
  const seats = stream.latest.config.seats
  assert.equal((await api('state')).json.directorPeeked, true)
  assert.equal((await api('takeover', { seat: 1 })).status, 409)
  await control('auto')
  await app.getActive().done
  const rows = (await api('replays')).json
  assert.ok(rows[0].audioCount > 0)
  assert.match(replayCards(rows), /全知回放/)
  const store = createReplayStore(replayRoot)
  let offline = false
  const fetcher = t.mock.method(globalThis, 'fetch', async (path,options) => {
    assert.ok(!offline, '断网后不应再请求语音')
    const replayKey=options.headers?.['X-Replay-Session']
    const res = await request(new URL(path, origin).pathname,null,{replayKey})
    assert.equal(res.status, 200)
    return new Response(res.bytes)
  })
  for (const track of ['director', 'public']) {
    const full = track === 'director'
    const recording = await store.loadReplay(launch.game, track)
    const response = await api('replays/' + launch.game + '?view=' + track)
    assert.deepEqual(response.json, recording)
    const replay = new ReplayDirector({...recording,replayKey:response.headers['x-replay-session']})
    assert.equal(replay.mode, 'replay')
    assert.equal(replay.seek(-1), replay.frames[0])
    assert.equal(replay.frames.length, rows[0].frames[track])
    const steps = timeline(replay, full)
    assert.equal(steps.length, replay.frames.length)
    if (full) {
      assert.match(JSON.stringify(replay.frames), new RegExp(secret))
      assert.ok(timeline(replay, false).length < steps.length)
    } else assert.doesNotMatch(JSON.stringify(replay.frames), new RegExp(secret))
    offline = false
    assert.equal(await replay.preload(new AbortController().signal),0)
    offline = true
    const requests = fetcher.mock.callCount()
    const nights = new Set()
    for (const { index } of steps) {
      const frame = replay.seek(index)
      const view = project(frame, true)
      assert.equal(replay.frame, frame)
      assert.deepEqual(view.config.seats, seats)
      for (const { id, coat } of seats) assert.equal(idlePose(id, view).asset, 'coat-' + coat)
      assert.ok(!frame.seat)
      if (view.audio) assert.deepEqual(Buffer.from(await replay.audio.get(view.audio).arrayBuffer()), voice)
      if (!full) {
        assert.ok(!frame.observer && !frame.thoughts && !frame.identities)
        assert.ok(locks(frame, false).view)
        assert.ok(audit(frame,view).isolated)
        if (view.phase==='night') {
          const { audio, cues } = view
          assert.equal(audio, '/voice/'+frame.game+'/'+frame.seq+'-0.wav')
          assert.deepEqual(cues, [[0,'天黑了。']])
        }
        if (!view.result) assert.ok(!view.roles && !view.finale && !view.recap)
        if (frame.phase === 'night') {
          assert.ok(!nights.has(frame.day))
          nights.add(frame.day)
          assert.equal(view.line, '天黑了。')
        }
      }
    }
    const last = project(replay.seek(steps.length + 1), full)
    assert.equal(last.phase, 'end')
    assert.equal(steps.at(-1).mark, '终局')
    assert.match(report(last), /盐湖真相复盘馆/)
    assert.match(logPanel(last), /终局复盘/)
    assert.equal(fetcher.mock.callCount(), requests)
  }
})

test('双击启动入口可执行，Bash 语法通过', async () => {
  const path = fileURLToPath(new URL('../../start-arena.command', import.meta.url))
  assert.ok((await stat(path)).mode & 0o111)
  execFileSync('bash', ['-n', path])
})

test('生产入口全依赖闭包不携带本地裁判，默认待机，大厅仅两页，浏览器保留焦点导航', async () => {
  const root = new URL('../../web/',import.meta.url)
  const visited = new Set()
  async function walk(url) {
    if (visited.has(url.href)) return
    visited.add(url.href)
    assert.ok(url.href.startsWith(root.href+'js/'))
    const source=await readFile(url,'utf8')
    assert.doesNotMatch(source,/mock-director|sim-scenarios|debug-studio|tests\/fixtures|function\s*\*\s*match\(|demo-.*\.wav|模拟剧场|高光与审计|离线演示/)
    for (const hit of source.matchAll(/(?:from\s*|import\s*\(?\s*)['"]([^'"]+)['"]/g)) await walk(new URL(hit[1],url))
  }
  await walk(new URL('js/main.js',root))
  assert.ok(visited.has(new URL('js/replay-director.js',root).href))
  assert.ok(visited.has(new URL('js/replay-transport.js',root).href))
  const main=await readFile(new URL('js/main.js',root),'utf8')
  assert.doesNotMatch(main,/['"]debug['"]|\bTab\b|\bd:\s*['"]/)
  assert.match(main,/function enterIdle\(/)
  const html=await readFile(new URL('index.html',root),'utf8')
  assert.match(html,/class="idle"[\s\S]*自由组局 · 开启新局[\s\S]*真实对局与录像/)
  assert.match(html,/点击开启实时语音/)
  assert.equal(hall().match(/data-hall=/g).length,2)
  for (const file of ['../start-preview.command','js/debug-studio.js','js/mock-director.js','js/sim-scenarios.js']) {
    await assert.rejects(stat(new URL(file,root)),{code:'ENOENT'})
  }
})

test('语音分句只定位高亮，清洗、额外播报和无声分页均按原文回拼，整幕预算与导演一致', () => {
  const line='**我**保3号。\n\n<低声>  先听完发言。'+'再逐项核对票型。'.repeat(16)
  for (const cues of [undefined,[[0,'我保3号。'],[2,'先听完发言。'],[3,'再逐项核对票型。']],[[0,'逐票播报'],[1,'总结']]]) {
    const f={line,fx:'speech',audio:cues && '1.wav',cues}
    const segments=speechScript(f)
    assert.equal(segments.map(s=>s.text).join(''),line)
    if (cues) assert.equal(segments[0].cue,0)
    assert.equal(readingMs(f),displayMs(f))
  }
  const observer={fx:'plot',dialogue:[{text:line},{text:'过'}],quote:'心声'}
  assert.equal(readingMs(observer),displayMs({observer}))
})

test('录像去重、只对导演语音发送回放授权，缺失独立统计并可取消', async t => {
  const pub='/voice/game/1-1.wav', hidden='/voice/game/d-2-0.wav'
  const replay=new ReplayDirector({frames:[{audio:pub},{audio:pub},{observer:{audio:hidden}},{observer:{audio:hidden}}],replayKey:'本局授权'})
  const calls=[]
  t.mock.method(globalThis,'fetch',async (path,{headers})=>{
    calls.push([path,headers['X-Replay-Session']])
    return new Response(path===pub?voice:null,{status:path===pub?200:404})
  })
  assert.equal(await replay.preload(new AbortController().signal),1)
  assert.deepEqual(calls,[[pub,undefined],[hidden,'本局授权']])
  await assert.rejects(replay.preload(AbortSignal.abort()),{name:'AbortError'})
  assert.equal(calls.length,2)
})

test('终局荣誉条、命运牌和角色档案共用原评分，旧录像现场补算，和局只显示 MVP', () => {
  for (const mode of ['classic','extra','draw']) {
    const view = project(new Director(mode).frames.at(-1))
    const ratings = rateMatch(view), { mvp, svp, seats } = ratings
    const old = { ...view, finale: undefined }
    const saved = { ...view, finale: { ...view.finale, ratings } }
    const html = report(saved), bar = finaleMvp(saved), roster = finaleRoster(saved)
    assert.ok(bar && html.includes(bar) && html.indexOf(bar) < html.indexOf('全席身份与命运'))
    assert.ok(html.includes(roster))
    assert.equal(finaleMvp(old), bar)
    assert.equal(finaleRoster(old), roster)
    assert.equal(report(old), html)
    assert.equal(bar.includes('SVP'), !!svp)
    assert.equal((roster.match(/class="rating-score"/g) || []).length, view.config.n)
    for (const { id, model, role, score, grade, title, tags, comment } of Object.values(seats)) {
      const detail = profile(saved, id)
      const card = roster.match(new RegExp('<button [^>]*data-profile="'+id+'".*?</button>', 's'))[0]
      assert.equal(detail, profile(old, id))
      assert.match(detail, /class="portrait".*class="profile-rating".*class="radar"/s)
      for (const text of [score+' · '+grade, comment]) assert.ok(card.includes(text) && detail.includes(text))
      for (const tag of tags) assert.ok(detail.includes(tag))
      assert.equal(card.includes('data-award='), !!title)
      if (id!==mvp && id!==svp) continue
      const award = 'data-award="'+title.toLowerCase()+'"'
      assert.ok(card.includes(award) && detail.includes(award) && detail.includes(title))
      const button = bar.match(new RegExp('<button [^>]*data-profile="'+id+'".*?</button>', 's'))[0]
      for (const text of [modelFull(model),role,title,score+' · '+grade,...tags,comment]) assert.ok(button.includes(text))
    }
    seats[mvp].comment = '原评分<保留>。'
    for (const content of [report(saved),profile(saved,mvp),finaleRoster(saved)]) {
      assert.match(content,/原评分&lt;保留&gt;。/)
      assert.doesNotMatch(content,/<保留>/)
    }
    for (const version of [undefined, 1, '3', 5]) {
      const stale = { ...saved, finale:{ ...saved.finale, ratings:{ ...ratings, version, mvp:svp } } }
      assert.equal(report(stale), html)
      assert.equal(profile(stale,mvp), profile(old,mvp))
    }
    const archivedV2 = { ...saved, finale:{ ...saved.finale, ratings:{ ...ratings, version:2 } } }
    assert.match(report(archivedV2), /原评分&lt;保留&gt;。/)
    const live = project({ ...saved, phase:'night' })
    assert.doesNotMatch(report(live)+profile(live,mvp)+finaleMvp(live)+finaleRoster(live), /rating-score|MVP|SVP|原评分/)
  }
})

test('仅九席组局可切换 GPT 专场，排座洗牌后仍能识别阵容', () => {
  const nine = preset(9)
  assert.doesNotMatch(setupPanel(preset(7),0), /GPT 专场/)
  assert.match(setupPanel(nine,0), /data-key="gpt"[^>]*aria-pressed="false"[^>]*>GPT 专场/)
  nine.seats.forEach((s,i)=>{ s.model=GPT_MODELS[8-i] })
  const panel = setupPanel(nine,0)
  assert.match(panel, /data-key="gpt"[^>]*aria-pressed="true"/)
  for (const name of GPT_MODELS) assert.ok(panel.includes(name))
})

test('复盘专区仅终局可见，双轨按座号展示，赛后原声无导演令牌且可断网回听', async t => {
  const { app, api, request } = await theatre(t, { invoke: async(id,prompt)=>{
    if (!prompt.jsonSchema.properties.lessons) return invoke(id,prompt)
    return {data:{speech:'下次投票前我会听完解释。<原声>',reflection:'这局我急着表态漏听了关键辩解，下局先观察全场反应再动手。',lessons:['先听解释','对照发言'],voice_emotion:'中性'}}
  }})
  const {game,links}=(await api('games',{config,blindStart:true,pace:'auto',voiceMode:'realtime'})).json
  const screen=await request(links.public)
  await app.getActive().done
  const end=screen.latest
  assert.equal(end.postgame.length,5)
  assert.doesNotMatch(JSON.stringify(end),new RegExp(secret))
  assert.deepEqual(project(end).postgame,end.postgame)
  for (const phase of ['ready','night','speak','waiting','reveal']) {
    assert.ok(!('postgame' in project({...end,phase})))
  }
  const html=report(project({...end,postgame:end.postgame.toReversed()}))
  for (const label of ['全员赛后复盘与心得','播放原声','按顺序连续播报全员赛后复盘','下局经验','对照发言','&lt;原声&gt;']) {
    assert.ok(html.includes(label))
  }
  assert.deepEqual([...html.matchAll(/data-review-seat="(\d+)"/g)].map(m=>+m[1]),[1,2,3,4,5])
  assert.doesNotMatch(html,/<原声>/)
  assert.doesNotMatch(replayCards((await api('replays')).json),/补跑赛后复盘/)
  let offline=false
  const seen=[]
  t.mock.method(globalThis,'fetch',async (url,{headers})=>{
    assert.ok(!offline)
    if (url.includes('/p-')) {
      seen.push(url)
      assert.deepEqual(headers,{})
    }
    const r=await request(url,null,{replayKey:headers['X-Replay-Session']})
    assert.equal(r.status,200)
    return new Response(r.bytes)
  })
  for (const view of ['director','public']) {
    const response=await api('replays/'+game+'?view='+view)
    const replay=new ReplayDirector({...response.json,replayKey:response.headers['x-replay-session']})
    assert.equal(replay.frames.filter(frame=>frame.phase==='end').length,1)
    offline=false
    assert.equal(await replay.preload(new AbortController().signal),0)
    offline=true
    for (const item of replay.seek(Infinity).postgame) {
      assert.deepEqual(Buffer.from(await replay.audio.get(item.audio).arrayBuffer()),voice)
    }
  }
  assert.equal(seen.length,10)
})

test('导演经验库与一次性补跑受本机授权、同源和受限链接隔离，允许单个或全部清空', async t => {
  const { app, api, request }=await theatre(t,{invoke:async (id,prompt)=>prompt.jsonSchema.properties.lessons?
    {data:{speech:'我会把理由说得更清楚。',reflection:'本局论证不够锋利没能带起节奏，下局要把矛盾点讲透。',lessons:['先找证据再说话'],voice_emotion:'中性'}}:invoke(id,prompt)})
  assert.match(setupPanel(config,0,'god',{voice:true}),/aria-checked="true" data-key="memory"/)
  assert.match(setupPanel(config,0,'god',{memory:false}),/aria-checked="false" data-key="memory"/)
  assert.match(livePanel(),/模型跨局经验库/)
  assert.equal((await api('games',{memory:1})).status,400)
  assert.equal((await api('games',{postgame:'关'})).status,400)
  const {game}=(await api('games',{config,blindStart:true,pace:'auto',postgame:false,voiceMode:'realtime'})).json
  await app.getActive().done
  const row=(await api('replays')).json[0]
  assert.match(replayCards([row]),/补跑赛后复盘/)
  for (const status of ['running','failed','stopped','interrupted']) {
    assert.doesNotMatch(replayCards([{...row,status}]),/补跑赛后复盘/)
  }
  for (const value of ['s=公开','stream=私屏','view=public']) {
    const referer=origin+'/?'+value
    assert.equal((await api('memory',null,{referer})).status,403)
    assert.equal((await api('memory',null,{referer,method:'DELETE'})).status,403)
    assert.equal((await api('replays/'+game+'/postgame',{},{referer})).status,403)
  }
  assert.equal((await request('/memory/models.json')).status,404)
  assert.equal((await request('/api/memory?s=伪造')).status,403)
  assert.deepEqual((await api('memory')).json,{})
  assert.equal((await api('replays/'+game+'/postgame',{})).status,200)
  const data=(await api('memory')).json
  assert.equal(Object.keys(data).length,5)
  assert.match(memoryPanel(data),/累计 1 局/)
  assert.match(memoryPanel(data),/先找证据再说话/)
  const model=Object.keys(data)[0]
  assert.equal((await api('memory?model='+encodeURIComponent(model),null,{method:'DELETE'})).status,204)
  assert.equal(Object.keys((await api('memory')).json).length,4)
  assert.equal((await api('memory',null,{method:'DELETE'})).status,204)
  assert.deepEqual((await api('memory')).json,{})
  assert.equal((await api('replays/'+game)).json.frames.at(-1).postgame.length,5)
})

test('回放双排时间条按过滤后的首幕跳轮，跳过等待并直达附有复盘的终局',async t=>{
  const {app,api}=await theatre(t,{invoke:async(id,prompt)=>prompt.jsonSchema.properties.lessons?
    {data:{speech:'应当多听不同的意见。',reflection:'盲目跟票容易落入圈套，下局会提前比对票型再决定立场。',lessons:['发言时说清理由'],voice_emotion:'中性'}}:invoke(id,prompt)})
  const {game}=(await api('games',{config,blindStart:true,pace:'auto',voice:false})).json
  await app.getActive().done
  const replay=new ReplayDirector(await app.store.loadReplay(game,'director'))
  const html=transport()
  assert.match(html,/quick-nav.*轮次快跳.*data-do="skipWait".*跳过等待.*data-do="jumpEnd".*直达复盘馆.*class="transport"/s)
  for (const attr of ['data-do="playReplay"','aria-label="演播时间轴"','data-do="pin"','data-speed="2"']) assert.ok(html.includes(attr))
  const list=replaySteps(replay,true,{skipWait:true})
  assert.ok(list.length<timeline(replay,true).length)
  assert.ok(list.every(({index})=>!['waiting','ready'].includes(replay.frames[index].phase)))
  const jumps=[...roundButtons(list).matchAll(/data-round-jump="(\d+)" data-mark="(\d+)">第 (\d+) 轮/g)]
  assert.equal(jumps.length,2)
  for (const [,day,position,label] of jumps) {
    assert.equal(day,label)
    assert.equal(+position,list.findIndex(s=>s.day===+day)+1)
    assert.equal(replay.seek(list[position-1].index).day,+day)
  }
  const bubble={style:{}},track={querySelector:()=>bubble}
  const speech=list.findIndex(({index})=>replay.frames[index].phase==='speak')
  const {speaker,day}=replay.frames[list[speech].index]
  assert.equal(previewStep(track,list,speech+1,true,replay),
    '第 '+(speech+1)+' 幕 · 第 '+day+' 天 · '+speaker+'号 '+modelFull(replay.frame.config.seats[speaker-1].model)+' 发言')
  const plot=list.findIndex(step=>step.mark==='密谋')
  assert.ok(plot>0)
  assert.match(previewStep(track,list,plot+1,true,replay),/夜 · .*密谋/)
  assert.doesNotMatch(previewStep(track,list,plot+1,false,replay),/号|密谋|狼人/)
  assert.equal(list.filter(step=>step.mark==='终局').length,1)
  const end=replay.seek(list.findLast(step=>step.mark==='终局').index)
  assert.equal(end,replay.frames.at(-1))
  assert.match(report(project(end)),/真相复盘馆.*全员赛后复盘与心得/s)
  assert.ok(!replaySteps({frames:replay.frames.filter(f=>!f.result)},true,{}).some(step=>step.mark==='终局'))
})

test('导演直播、回放与公开流都有独立声画和阅读设置，受限流不提供节奏控制',async t=>{
  const html=await readFile(new URL('../../web/index.html',import.meta.url),'utf8')
  assert.match(html,/data-speech-mode="card" data-speech-scale="normal"/)
  const bar=html.split('<nav id="bar"')[1].split('</nav>')[0]
  for (const key of ['auto','back','next','view','reflection','thoughts','log','setup','settings','fold'])
    assert.ok(bar.includes('data-do="'+key+'"'),key)
  for (const [stream,live] of [[false,false],[false,true],['公开观演',true],['公开观演',false]]) {
    const menu=settings(stream,live)
    for (const key of ['voice','bgm','effects','reflection','thoughts','bright','replay','full','idle','reconnect','logout'])
      assert.ok(menu.includes('data-do="'+key+'"'),key)
    for (const attr of ['data-vol="voice"','data-vol="bgm"','data-vol="effects"','data-speech-mode="card"','data-speech-mode="roll"',
      'data-speech-scale="normal"','data-speech-scale="large"','data-speech-scale="board"'])
      assert.ok(menu.includes(attr),attr)
    assert.match(menu,/人声语音.*data-icon="bgm".*背景音乐.*动作音效/s)
    assert.equal(menu.match(/min="0" max="100"/g).length,3)
    for (const rate of [.5,1,2]) assert.equal(menu.includes('data-speed="'+rate+'"'),!stream)
    for (const key of ['pin','skipWait','skipPass','jumpEnd'])
      assert.equal(menu.includes('data-do="'+key+'"'),!stream && !live,key)
  }
  const {app,media,element}=await playbackStage()
  t.after(app.stop)
  const input=element('背景音乐滑块')
  Object.assign(input,{dataset:{vol:'bgm'},value:'47',nextElementSibling:element('音量'),matches:s=>s==='[data-vol]'})
  element('#stage').fire('input',{target:input})
  assert.equal(input.nextElementSibling.textContent,'47%')
  for (const muted of [true,false]) {
    app.actions.bgm()
    assert.equal(element('#notice').textContent,'背景音乐 · '+(muted?'关':'开'))
    assert.equal(app.prefs.bgmMuted,muted)
    assert.equal(app.prefs.bgmVolume,.47)
    assert.equal(app.prefs.effectsVolume,.68)
    assert.equal(media.muted,false)
    assert.equal(media.paused,false)
  }
})

test('开局速览随板子刷新，复用卷宗胜负条款，录像卡按实际 AI 席数提示补齐',()=>{
  const c={...preset(10),gods:['预言家','女巫','猎人','守卫'],sheriff:true,focus:true,self:'仅首夜'}
  const panel=setupPanel(c,0)
  assert.match(panel,/<details class="rule-preview"\s*>.*当前板子规则速览/s)
  for (const term of ['方案 A','严格多于','仍有毒药','人数相等不提前判胜','屠边','自救仅首夜','奶穿','1.5 票',
    '交徽或撕徽','焦点对质 · 开启','不限时思考','两整轮无减员']) assert.ok(panel.includes(term),term)
  const small=setupPanel({...preset(5),sheriff:false,focus:false,gods:['预言家']},0)
  assert.match(small,/屠城 · 5 席/)
  assert.match(small,/警长 · 关闭/)
  assert.doesNotMatch(small,/1\.5 票|双瓶 · 自救|焦点对质 · 开启/)
  const row={game:'补齐',createdAt:new Date().toISOString(),status:'ended',config:c,frames:{public:22},audioCount:0}
  assert.match(replayCards([row]),/补跑赛后复盘/)
  assert.match(replayCards([{...row,postgameCount:9}]),/补齐缺失复盘 \(9\/10\)/)
  assert.match(replayCards([{...row,hasHuman:true,postgameCount:8}]),/补齐缺失复盘 \(8\/9\)/)
  assert.doesNotMatch(replayCards([{...row,hasHuman:true,postgameCount:9},{...row,status:'stopped',postgameCount:2}]),/data-backfill/)
})

test('预取为空按需补取，公开路径不带令牌，导演夜行限制本局授权，取消不回填缓存',async t=>{
  const path='/voice/game/1-2.wav',hidden='/voice/game/d-2-0.wav'
  const frame={game:'game',phase:'night',observer:{audio:hidden}}
  const director={audio:new Map([[path,null],[hidden,new Blob()]]),replayKey:'本局授权'}
  const {signal}=new AbortController()
  const fetcher=t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(options.redirect,'error')
    assert.equal(options.mode,'same-origin')
    assert.deepEqual(options.headers,url===hidden?{'X-Replay-Session':'本局授权'}:{})
    return new Response(voice)
  })
  for (const url of [path,'/voice/game/p-2.wav','assets/audio/judge-night.wav',hidden]) {
    const blob=await replayAudio(director,url,frame,true,signal)
    assert.deepEqual(Buffer.from(await blob.arrayBuffer()),voice)
    assert.equal(await replayAudio(director,url,frame,true,signal),blob)
  }
  assert.equal(await replayAudio(director,hidden,frame,false,signal),undefined)
  assert.equal(await replayAudio({...director,replayKey:null},hidden,frame,true,signal),undefined)
  for (const audio of ['/voice/other/d-2-0.wav','https://example.org/voice/game/d-2-0.wav','/voice/game/2-1.wav'])
    assert.equal(await replayAudio(director,audio,{...frame,observer:{audio}},true,signal),undefined)
  assert.equal(fetcher.mock.calls.length,4)
  const stale='/voice/game/3-0.wav',controller=new AbortController()
  const request=replayAudio(director,stale,frame,false,controller.signal)
  controller.abort()
  await assert.rejects(request,{name:'AbortError'})
  assert.ok(!director.audio.has(stale))
})

// 在隔离上下文运行正式入口的事件处理器。只替换画布、排版测量与浏览器时钟，不向生产页注入测试入口。
async function playbackStage(cloud) {
  const {runInNewContext}=await import('node:vm')
  const url=new URL('../../web/js/main.js',import.meta.url)
  const source=await readFile(url,'utf8')
  const nodes=new Map(),timers=new Set()
  function element(key) {
    if (nodes.has(key)) return nodes.get(key)
    const classes=new Set(),handlers={}
    const node={dataset:{},style:{setProperty(){},removeProperty(){}},children:[],firstChild:{append(){}},
      get className(){return [...classes].join(' ')},set className(value){classes.clear();classes.add(value)},
      classList:{contains:name=>classes.has(name),add:name=>classes.add(name),remove:name=>classes.delete(name),
        toggle(name,on=!classes.has(name)){if (on) classes.add(name);else classes.delete(name);return on}},
      matches:selector=>classes.has(selector.slice(1)),querySelector:selector=>element(key+selector),
      querySelectorAll:()=>[],getContext(){},getAttribute(){},setAttribute(){},removeAttribute(){},
      replaceChildren(){this.innerHTML=''},scrollTo(){},scrollIntoView(){},addEventListener(name,fn){handlers[name]=fn},
      fire(name,event){handlers[name](event)}}
    nodes.set(key,node)
    return node
  }
  element('#surface.transcript').children=[element('句一'),element('句二')]
  element('#surface').querySelector=s=>s==='.lines'?null:element('#surface'+s)
  const media=element('#voice')
  Object.assign(media,{paused:true,ended:false,currentTime:0,duration:10,pauses:0,loads:0,plays:0,
    pause(){this.pauses++;this.paused=true},load(){this.loads++},
    async play(){this.plays++;this.paused=false;this.currentSrc=this.src}})
  const env={URL,URLSearchParams,AbortController,performance,location:new URL(origin),
    document:{querySelector:element,querySelectorAll:()=>[],createElement:element,addEventListener(){}},
    setTimeout(fn){timers.add(fn);return fn},clearTimeout(fn){timers.delete(fn)},
    getComputedStyle:()=>({lineHeight:'45px'}),cancelAnimationFrame(){}}
  for (const [,file] of source.matchAll(/from '(\.\/[^']+\.js)'/g))
    Object.assign(env,await import(new URL(file,url)))
  env.bindRounds=()=>{}
  if (cloud) env.detectCloud=async()=>cloud
  const body=source.slice(source.indexOf('const $='),source.lastIndexOf("if (stream) bar.classList")).replace('export {pages}','')
  const app=await runInNewContext(`(async()=>{
    ${body}
    visual=()=>{}
    prefs.pinTransport=false
    return {actions,prefs,changeReading,schedule,seekPart,drainLive,toggleReview,
      start(d){director=d;auto=true;render(d.frame,true,true)},
      live(f){director=null;auto=false;liveStream={game:f.game};showLive(f)},
      queue(f){director=null;stream='公开';pendingLive.push(f);drainLive()},
      current:()=>frame,clip:()=>clip,timer:()=>timer,stop}
  })()`,env)
  const speech={game:'game',config,day:2,phase:'speak',speaker:1,observer:{identities:{1:'平民'},quote:secret},
    title:'发言',line:'我保4号。我踩3号。',audio:'/voice/game/1-1.wav',cues:[[0,'我保4号。'],[4,'我踩3号。']]}
  const replay=new ReplayDirector([speech,{...speech,speaker:2,seq:2,audio:'/voice/game/2-2.wav'}])
  for (const f of replay.frames) replay.audio.set(f.audio,new Blob([voice]))
  app.start(replay)
  await app.clip().ready
  await wait(0)
  return {app,media,element,timers,replay}
}

test('白板舞台播放与重听保留帧映射，第二次终局更新后按座号连播新映射',async t=>{
  const {app,media,replay}=await playbackStage({gateway:'https://gateway.invalid'})
  t.after(app.stop)
  const calls=[]
  t.mock.method(globalThis,'fetch',async url=>{
    calls.push(url)
    return new Response(voice)
  })
  const day={...replay.frame,observer:undefined}
  const link=name=>'https://memory.invalid/audio/game/'+name+'.m4a?authorized'
  day.audioUrls={[day.audio]:link('1-1')}
  const playing=async()=>{
    await app.clip().ready
    await wait(0)
    assert.equal(media.paused,false)
  }
  app.live(day)
  await playing()
  app.actions.replay()
  await playing()
  const end={...day,phase:'end',result:'和局',audio:'/voice/game/2-0.wav',audioUrls:{'/voice/game/2-0.wav':link('2-0')}}
  app.live(end)
  await playing()
  const postgame=[2,1].map(id=>({id,model:config.seats[id-1].model,role:'平民',speech:'复盘。',lessons:['核对票型'],
    audio:'/voice/game/p-'+id+'.wav',cues:[[0,'复盘。']]}))
  app.live({...end,postgame,audioUrls:Object.fromEntries(postgame.map(item=>[item.audio,link('p-'+item.id)]))})
  app.toggleReview('all')
  await playing()
  media.ended=true
  media.fire('ended')
  await playing()
  assert.deepEqual(calls,['1-1','1-1','2-0','p-1','p-2'].map(link))
})

test('玩家和法官原声结束前定时器不能抢切，过期结束事件无效，正常结束后才自动前进',async t=>{
  const {app,media,timers,replay}=await playbackStage()
  t.after(app.stop)
  for (const judge of [false,true]) {
    app.clip().judge=judge
    app.schedule(1)
    app.timer()()
    assert.equal(replay.index,0)
    assert.equal(media.paused,false)
  }
  app.clip().judge=false
  media.ended=true
  media.currentSrc='旧幕'
  media.fire('ended')
  const previous=app.timer()
  media.currentSrc=app.clip().url
  media.fire('ended')
  assert.notEqual(app.timer(),previous)
  assert.ok(timers.has(app.timer()))
  app.timer()()
  assert.equal(replay.index,1)
})

test('全文、字号、声画偏好、同幕过滤和公开切视角都不重置音源，分句点读连续播放',async t=>{
  const {app,media,element,replay}=await playbackStage()
  t.after(app.stop)
  media.currentTime=2.25
  const before=app.clip(),audio=()=>[media.src,media.currentTime,media.pauses,media.loads,media.plays,media.paused]
  const original=audio()
  const text=()=>element('#surface').innerHTML
  assert.match(text(),/class="coin">1号.*class="speaker".*平民.*第 2 天 · 公开.*口述.*提词卷.*重听发言.*重听/)
  for (const patch of [{speechMode:'roll'},{speechScale:'board'},{speechMode:'card'},{speechScale:'large'}]) {
    app.changeReading(patch)
    assert.deepEqual(audio(),original)
  }
  for (const key of ['skipWait','skipPass','bright','reflection','thoughts','thoughts','fold','fold','view']) {
    app.actions[key]()
    assert.equal(replay.index,0)
    assert.equal(app.clip(),before)
    assert.deepEqual(audio(),original)
  }
  assert.doesNotMatch(text(),/平民/)
  assert.equal(element('#below').innerHTML,'')
  app.actions.view()
  assert.deepEqual(audio(),original)
  assert.match(text(),/平民/)
  app.seekPart(1)
  await wait(0)
  assert.equal(media.currentTime,4)
  assert.equal(media.paused,false)
  assert.equal(media.pauses,original[2])
  assert.equal(app.clip(),before)
  replay.frame.cues=[[0,replay.frame.line]]
  app.actions.replay()
  await wait(0)
  app.seekPart(1)
  await wait(0)
  assert.equal(media.currentTime,5)
  assert.equal(media.paused,false)
})

test('直播同局快照在原声收尾后展示，不向裁判补发步进',async t=>{
  const {app,media,replay}=await playbackStage()
  t.after(app.stop)
  const next={...replay.frames[1],audio:undefined,cues:undefined}
  app.queue(next)
  assert.equal(app.current(),replay.frame)
  media.ended=true
  media.fire('ended')
  assert.equal(app.current(),next)
})

test('三字体跨平台顺序固定，宋体和楷体均有系统保底',async()=>{
  const css=await readFile(new URL('../../web/salt-lake.css',import.meta.url),'utf8')
  const fonts={
    sans:'-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Segoe UI","Microsoft YaHei","Helvetica Neue","Noto Sans CJK SC",sans-serif',
    display:'-apple-system,BlinkMacSystemFont,"SF Pro Display","PingFang SC","Segoe UI","Microsoft YaHei","Helvetica Neue","Noto Sans CJK SC",sans-serif',
    song:'"Songti SC","STSong","Noto Serif SC","Source Han Serif SC","Noto Serif CJK SC","STZhongsong","FangSong","SimSun","NSimSun",serif',
    kai:'"Kaiti SC","STKaiti","LXGW WenKai","KaiTi","BiauKai","SimKai","FangSong",serif'
  }
  for (const [name,stack] of Object.entries(fonts)) {
    const matches=[...css.matchAll(new RegExp('--'+name+':\\s*([^;}]+)','g'))]
    assert.deepEqual(matches.map(m=>m[1].trim().replace(/\s*,\s*/g,',')),[stack],name)
  }
  assert.doesNotMatch(css.replace(/--song:[^;]+;/,''),/SimSun/i)
  assert.doesNotMatch(css,/@import|@font-face|https?:\/\//i)
})

test('字体增强不阻塞首屏，离线、单文件未取得素材表、已有宋体和苹果电脑不发外部请求',async t=>{
  browser(t)
  const installed=[],callbacks=[],requests=[]
  const nav={platform:'Win32',onLine:false}
  let song=false
  class Face {
    constructor(family,source,options) { Object.assign(this,{family,source,options}) }
    load() { return song && this.source.includes('Songti SC')?Promise.resolve(this):Promise.reject() }
  }
  const env={navigator:nav,FontFace:Face,document:{fonts:{add:face=>installed.push(face)}},
    requestIdleCallback:fn=>callbacks.push(fn)}
  for (const [name,value] of Object.entries(env)) {
    const old=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{configurable:true,value})
    t.after(()=>old?Object.defineProperty(globalThis,name,old):delete globalThis[name])
  }
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    requests.push({url,options})
    return new Response('@font-face{src:url("./files/abc-1.woff2");unicode-range:U+4E00-9FFF;}'+
      '@font-face{src:url(https://other.invalid/bad.woff2);unicode-range:U+0041;}')
  })
  enhanceFonts()
  nav.onLine=true
  enhanceFonts({gateway:''})
  globalThis.location=new URL('file:///board.html')
  enhanceFonts()
  globalThis.location=new URL(origin)
  nav.platform='MacIntel'
  enhanceFonts()
  assert.equal(callbacks.length,0)
  nav.platform='Win32'
  song=true
  enhanceFonts()
  await callbacks.shift()()
  song=false
  enhanceFonts()
  assert.equal(requests.length,0)
  await callbacks.shift()()
  assert.equal(requests.length,2)
  for (const {url,options} of requests) {
    assert.equal(new URL(url).origin,'https://cdn.jsdelivr.net')
    assert.equal(options.credentials,'omit')
    assert.equal(options.referrerPolicy,'no-referrer')
    assert.equal(options.redirect,'error')
  }
  assert.deepEqual(installed.map(f=>f.family).sort(),['LXGW WenKai','Noto Serif SC'])
  for (const face of installed) {
    assert.match(face.source,/\/files\/abc-1\.woff2/)
    assert.deepEqual(face.options,{display:'swap',unicodeRange:'U+4E00-9FFF'})
  }
  nav.onLine=true
  enhanceFonts()
  nav.onLine=false
  await callbacks.shift()()
  assert.equal(requests.length,2)
  nav.onLine=true
  globalThis.fetch.mock.mockImplementation(async ()=>{throw new TypeError('无法访问字体源')})
  enhanceFonts()
  await callbacks.shift()()
  assert.equal(installed.length,2)
})

test('三字体视觉均衡契约：主标题与操作按钮用宋体，发言正文与数字用无衬线，心声与密谋用楷体，禁用粗描边、重字重与套框',async()=>{
  const css=await readFile(new URL('../../web/salt-lake.css',import.meta.url),'utf8')
  assert.doesNotMatch(css,/Georgia|Times New Roman|text-stroke/i)
  assert.doesNotMatch(css,/font(?:-weight)?\s*:\s*(?:[\w-]+\s+)*(?:[7-9]\d\d|1000|bold(?:er)?)\b|box-shadow\s*:[^;}]*\binset\b/i)
  for (const [,shadow] of css.matchAll(/text-shadow:\s*([^;}]+)/g))
    assert.doesNotMatch(shadow.replace(/rgba?\([^)]+\)/g,''),/,/,'文字只保留一层微影')
  assert.match(css,/\.corners\s*\{\s*display:\s*none/)
  const rule=selector=>css.split('\n'+selector+' {')[1]?.split('}')[0]
  for (const selector of ['h1','#surface h2','.sheet-title h2,.scroll-title h2,#human h2','.declaration h2',
    '.chapter','#sheet h3,.recap h3','.museum header','#popover h3','.row strong,#balance strong,.cast-title strong',
    '.rule-preview summary','.memory-library summary','summary','#model-memory summary','.star-map header',
    '#script','#trail','#dock','#parts.meter button','.altars b','.medal strong','.invitation b',
    '#sheet.series h3','.series-podium header span','.honor-mark',
    '#bar','#bar [data-do=fold],#unfold','#surface header button,#below.fold button','#report button','.quick-nav',
    '.close','.tabs button','[data-round]','#rounds button','.legend','.tools button','.segments button','.row .submit',
    '.secondary,.targets button,.invitation button,.recording button','#idle button','#postgame button'])
    assert.match(rule(selector),/font:\s*400 [^;]*var\(--song\)/,selector)
  assert.match(rule('h1'),/\.78rem\/1\.09 var\(--song\);letter-spacing:\.07em/)
  assert.doesNotMatch(rule('#script.fault'),/font(?:-weight|-family)?:/)
  for (const selector of ['#idle header strong','button','#unlock','.night-card header>strong,.turn header']) {
    assert.match(rule(selector),/font-family:\s*var\(--song\)/,selector)
    assert.match(rule(selector),/font-weight:\s*400\b/,selector)
  }
  for (const selector of ['.join','.choices button','.rounds button,.quick-nav .toggle,.quick-nav [data-do=jumpEnd],#dock .transport .toggle'])
    assert.match(rule(selector),/font-family:\s*var\(--song\)/,selector)
  for (const selector of ['body','.transcript','.lines button','.review-grid p','.rating-comment'])
    assert.match(rule(selector),/font:\s*400 [^;]*var\(--sans\)/,selector)
  for (const selector of ['#surface','#surface p','.entry p,.secret p'])
    assert.doesNotMatch(rule(selector)??'',/font(?:-family)?:/,selector+' 应继承无衬线体')
  assert.match(rule('.entry p,.secret p'),/font-size:\.265rem/)
  const main=await readFile(new URL('../../web/js/main.js',import.meta.url),'utf8')
  assert.doesNotMatch(main,/scaleX\(|--fit|Math\.max\(86,/)
  assert.doesNotMatch(css,/scaleX\(|--fit/)
  assert.match(rule('#surface p'),/letter-spacing:\.015em;line-height:1\.3/)
  assert.match(rule('#surface h2'),/margin:0 0 \.12rem/)
  assert.match(rule('.lines button.dense[aria-current=true]'),/letter-spacing:0/)
  for (const selector of ['#summary:has(.dense) h1','#scores.dense'])
    assert.match(rule(selector),/line-height:1\.18/)
  assert.match(rule('.seat :is(.state,.role,.tip)'),/text-overflow:ellipsis/)
  assert.match(main,/p\.style\.maxWidth=available\/100/)
  for (const selector of ['#below.fold .mind','.wolf-lines','.wolf-plots p','.private-note','#below small','.declaration small',
    '.decision-item p','.secret[data-thought-group] p','#sheet .series-podium p'])
    assert.match(rule(selector),/font:\s*400 [^;]*var\(--kai\)/,selector)
  for (const selector of ['#chapter','.seat','.seat .plate','#cast-list button','.speech-roll .speaker','.seat .vote-tally','#parts.meter','.metrics strong',
    '.seat .plate .vendor','.review-grid .row strong,#model-memory .row strong,.recording .row strong','.rating-score','.transport'])
    assert.match(rule(selector),/font:\s*[45]00 [^;]*var\(--(?:sans|display)\)/,selector)
  assert.match(rule('.seat-ref'),/font:\s*500 \.96em var\(--sans\)/)
  const tabular=new Set([...css.matchAll(/([^{}]+)\{[^{}]*font-variant-numeric:\s*tabular-nums/g)]
    .flatMap(([,selectors])=>selectors.trim().split(/\s*,\s*/)))
  for (const selector of ['#surface p','#scores','.seat','.seat-ref','.seat .vote-tally','#parts.meter','.metrics strong','table','.rating-score'])
    assert.ok(tabular.has(selector),selector+' 应使用等宽数字')
  assert.match(rule('.star-seat text'),/stroke-width:1\.5px/)
  assert.match(rule('.flow'),/color:var\(--hue\).*stroke-width:var\(--width\)/)
  assert.match(rule('.flow path'),/vector-effect:non-scaling-stroke/)
  assert.match(rule('.legend button::before'),/height:var\(--width\).*background:currentColor/)
  assert.match(rule('.flow:is(.support,.doubt,.changed)'),/stroke-dasharray:var\(--dash\) var\(--gap\)/)
  assert.match(rule('.legend :is(.support,.doubt,.changed)::before'),/repeating-linear-gradient.*var\(--dash\).*var\(--gap\)/s)
  const hues = new Set()
  for (const [key,hue,width,dash] of [
    [':is(.vote,.revote)','#ff6b72',1.6],['.elect','#5ec8f2',1.6],['.heavy','#ff9176',2.3],
    ['.changed','#e28cff',1.8,[7,4]],['.support','#57deb2',1.4,[2.5,4.5]],['.doubt','#f7c96b',1.4,[4.5,4]],
    ['.shot','#ff793e',2.2],['.knife'],['.guard'],['.inspect'],['.medicine']
  ]) {
    const style = rule('.star-map '+key)
    const color = style.match(/--hue:(#\w+)/)[1]
    assert.ok(!hues.has(color),key)
    hues.add(color)
    if (hue) assert.equal(color,hue)
    if (width) assert.equal(parseFloat(style.split('--width:')[1]),width)
    assert.deepEqual([...style.matchAll(/--(?:dash|gap):([\d.]+)px/g)].map(m=>+m[1]),dash || [])
  }
  assert.doesNotMatch(css,/\.bright-board [^{]*\.flow[^{]*\{[^}]*stroke-width:/)
})

test('全文和心声共用四边羽化柔雾，保留三档字号与常驻触控条，拖动预览由手指释放',async t=>{
  const css=await readFile(new URL('../../web/salt-lake.css',import.meta.url),'utf8')
  assert.match(css,/\.speech-roll:before,#below\.fold:before\s*\{[^}]*mask-image:[^}]*mask-composite:intersect/)
  assert.match(css,/\.night #surface\.prompter,#below\.fold\s*\{[^}]*--mist:radial-gradient/)
  const bare=['#surface.prompter','#surface p','.speech-roll','.speech-roll header','#surface header button','.caption',
    '.transcript','.lines button','#below.fold .mind',
    '#below.fold','#below.fold header','#below.fold button','.change-mode','[data-do=replay]','[data-do=transcript]']
  for (const [,selectors,body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (selectors.split(',').some(s=>bare.some(name=>s.trim().endsWith(name))))
      assert.doesNotMatch(body,/\b(?:border(?:-width)?|box-shadow|background(?:-color)?)\s*:/,selectors)
  }
  for (const [size,type,leading,zoom] of [['normal','.33','.46',1],['large','.375','.53',1.06],['board','.43','.61',1.14]])
    assert.ok(css.includes('[data-speech-scale='+size+'] {--type:'+type+'rem;--leading:'+leading+'rem;--zoom:'+zoom+'}'),size)
  assert.match(css,/\.wolf-lines>div \{[^}]*border:none/)
  assert.match(css,/\.wolf-lines>div:before \{[^}]*height:1px;[^}]*linear-gradient/)
  assert.match(css,/#bar \{[^}]*opacity:1/)
  assert.doesNotMatch(css,/#bar:hover|#bar\.shown|\.track input:is\(:hover/)
  assert.match(css,/\.track\.previewing \.preview \{opacity:1/)
  const {app,element}=await playbackStage()
  t.after(app.stop)
  const track=element('滑轨'),dock=element('#dock')
  const target={value:1,parentElement:track,closest:()=>track,matches:s=>s==='.track input',
    setPointerCapture(id){assert.equal(id,9)}}
  for (const event of ['pointerup','pointercancel']) {
    dock.fire('pointerdown',{target,pointerId:9})
    assert.ok(track.classList.contains('previewing'))
    target.value=2
    element('#stage').fire('input',{target})
    assert.match(track.querySelector('.preview').textContent,/第 2 幕/)
    dock.fire(event,{target})
    assert.ok(!track.classList.contains('previewing'))
  }
})

test('过滤确实剔除当前幕才改跳最近合法幕，暂停中的公开声源切视角仍暂停',async t=>{
  const {app,media,replay}=await playbackStage()
  t.after(app.stop)
  const first=replay.frame
  replay.frames.splice(1,0,{...first,line:'过',cues:[[0,'过']]})
  replay.seek(1)
  app.start(replay)
  await wait(0)
  const removed=app.clip()
  app.actions.skipPass()
  assert.equal(replay.index,2)
  assert.ok(removed.controller.signal.aborted)
  await wait(0)
  app.actions.auto()
  const kept=app.clip(),pauses=media.pauses
  app.actions.view()
  assert.equal(app.clip(),kept)
  assert.equal(media.pauses,pauses)
  assert.equal(media.paused,true)
})

test('系列赛封面置顶，合集中重叠单局只折叠一次，三甲、九席榜、走势和两轨回放按局次呈现',()=>{
  const config=preset(9)
  const roles={1:'猎人',2:'女巫',3:'预言家',4:'狼人',5:'狼人',6:'狼人',7:'平民',8:'平民',9:'平民'}
  const rows=Array.from({length:11},(_,i)=>({game:'game-'+i,config,createdAt:'2026-01-01T00:00:00Z',
    status:'ended',result:i===3?'和局':'好人胜',audioCount:12,frames:{public:30,director:34}}))
  const games=rows.slice(1)
  const list=[{id:'a',title:'盐湖 <锦标赛>',subtitle:'十局',gameCount:10,gameIds:games.map(r=>r.game),
    totalAudio:120,goodWins:9,wolfWins:0,draws:1,champion:{model:'冠军',powerScore:83.5,rawAvgScore:81}}]
  const cover=seriesCards(list)
  assert.match(cover,/盐湖 &lt;锦标赛&gt;/)
  assert.match(cover,/10 局 · 120 段原声/)
  assert.match(cover,/好人 9 胜 · 狼人 0 胜 · 1 和/)
  assert.match(cover,/总冠军.*冠军.*综合 83\.5.*原始均分 81\.0/)
  assert.match(cover,/data-series="a">查看十局总览与排行榜/)
  const archive=replayCards(rows,[...list,{...list[0],id:'b'}])
  assert.equal(archive.startsWith(cover),true)
  const [direct,fold]=archive.split('<details class="series-fold"')
  assert.match(direct,/data-series="b"/)
  assert.match(direct,/data-game="game-0"/)
  assert.doesNotMatch(direct,/data-game="game-1"/)
  assert.doesNotMatch(fold,/^[^>]*open|data-game="game-0"/)
  assert.match(fold,/已打包进合集的单局录像（10 局）/)
  assert.equal(fold.match(/class="recording"/g).length,10)
  assert.doesNotMatch(replayCards(games,list),/尚无真实录像/)
  assert.doesNotMatch(replayCards(rows),/series-fold|series-cover/)
  const detail=summarizeSeries({title:'荣誉榜',summary:'复盘 <原文>',highlights:[{title:'看点',text:'比分'}]},
    games.map((meta,i)=>({matchNo:i+1,gameId:meta.game,meta,
      endFrame:{result:meta.result,config,day:2,roles,history:[],alive:[],phase:'end'}})))
  const panel=seriesPanel(detail)
  assert.match(panel,/data-do="backLive".*返回录像馆/)
  assert.match(panel,/data-do="close"/)
  assert.doesNotMatch(panel,/class="corners"|NaN|undefined|<原文>/)
  assert.match(panel,/荣耀三甲[\s\S]*冠军[\s\S]*亚军[\s\S]*季军/)
  assert.equal(panel.match(/<article data-rank=/g).length,3)
  assert.match(panel,/九席综合实力排行榜/)
  assert.match(panel,/<details class="scoring-rules">.*计分与排位规则.*单局评分（v2）.*多局综合榜.*MVP 率 × 8 \+ SVP 率 × 3/s)
  assert.match(panel,/<th>综合实力分<\/th>/)
  assert.match(panel,/title="好人均分 [\d.]+"/)
  assert.match(panel,/title="狼人均分 [\d.]+"/)
  assert.equal(panel.match(/<small>原始均分 [\d.]+/g).length,3)
  assert.equal(panel.match(/<small>原始 [\d.]+/g).length,9)
  assert.equal(panel.match(/<tr data-rank=/g).length,9)
  assert.equal(panel.match(/class="series-score"/g).length,9)
  assert.match(panel,/十局总结复盘[\s\S]*<svg class="series-trend"[\s\S]*前半程[\s\S]*后半程/)
  assert.match(panel,/复盘 &lt;原文&gt;[\s\S]*看点/)
  assert.equal(panel.match(/<g transform="translate\([^"]+" data-result=/g).length,10)
  assert.equal(panel.match(/class="series-match"/g).length,10)
  for (const view of ['director','public']) {
    const buttons=[...panel.matchAll(new RegExp('data-watch="'+view+'" data-game="([^"]+)"','g'))]
    assert.deepEqual(buttons.map(m=>m[1]),list[0].gameIds)
  }
})

test('系列赛实录清单锁定九席十局顺序，加载本机真档核对胜负、评分、技能与复盘',async t=>{
  const root=fileURLToPath(new URL('../../replays/',import.meta.url))
  const id='gpt9-evolution-10games'
  const meta=JSON.parse(await readFile(join(root,'series',id+'.json'),'utf8'))
  const games=['981e3d73-191f-44ab-be33-c8941abbf31a','d5e8af69-eb5a-4ce2-97d0-600f30615bf4',
    '03e8f565-97be-4bb2-ba51-82af743a08e6','cac0e06e-337b-4361-a4de-10c3b29db286',
    '6eea330b-659a-4cee-b96f-4677ac448838','f27451d9-2101-45a1-bd7d-4b90ecaac911',
    '8dc784ff-f950-4a40-8f92-47cfdb209f50','7ac4cfb4-ec37-432c-aca6-9ea035365811',
    'dc688029-ee43-40c0-bd1b-96b6d45985c5','5355a1ea-ae6b-442c-af9e-2e22d4118c3f']
  assert.equal(meta.id,id)
  assert.deepEqual(meta.gameIds,games)
  assert.equal(meta.title,'GPT 九席进化锦标赛 · 十局合集')
  assert.equal(meta.subtitle,'9 款 GPT 模型（Sol/Astra xhigh · Terra/Luna max）带跨局复盘记忆连续激战十局')
  assert.match(meta.summary,/90\/90/)
  assert.match(meta.summary,/前 4 局用毒 1 中 3 误.*后 6 局用毒 5 中 1 误.*最后 4 局全部命中狼人/)
  assert.ok(meta.highlights.length>=3 && meta.highlights.length<=4)
  const replays=createReplayStore(root)
  const store=createSeriesStore(replays,{roster})
  const detail=await store.loadSeries(id)
  const rows=(await replays.listReplays()).filter(r=>games.includes(r.game))
  // 清单随仓库分发，个人原声与双轨不入库。空库须隐藏封面，不能凭清单伪造比赛结果。
  if (!rows.length) {
    t.diagnostic('本机尚无该系列的个人录像，核对空库行为')
    assert.equal(detail,null)
    assert.equal((await store.listSeries()).some(s=>s.id===id),false)
    return
  }
  assert.equal(rows.length,10)
  assert.ok(rows.every(r=>r.status==='ended' && r.memory && r.audioFiles.length===r.audioCount))
  const {overview:o,leaderboard:board,matches,records}=detail
  assert.deepEqual(matches.map(m=>m.gameId),games)
  assert.deepEqual(matches.map(m=>m.matchNo),[1,2,3,4,5,6,7,8,9,10])
  assert.deepEqual(matches.map(m=>m.days),[4,3,4,3,2,2,3,3,3,3])
  assert.deepEqual(matches.filter(m=>m.result==='狼人胜').map(m=>m.mvp.model),['GPT-6 Astra','GPT-6.1 Terra'])
  assert.ok(matches.every(m=>m.postgameCount===9 && m.mvpComment && m.svp.grade))
  assert.deepEqual(matches.map(m=>m.mvp.role),['猎人','狼人','平民','平民','女巫','狼人','女巫','女巫','女巫','预言家'])
  assert.deepEqual(matches.map(m=>m.mvp.score),[94,97,91,92,94,93,94,91,92,95])
  assert.deepEqual([o.games,o.goodWins,o.wolfWins,o.draws,o.avgDays,o.totalAudio,o.totalPostgame],[10,8,2,0,3,564,90])
  assert.deepEqual(o.skills,{witchSaves:10,saveUses:10,firstNightSaves:10,witchPoisonWolf:6,witchPoisonGood:4,
    hunterShotWolf:3,hunterShotGood:0,seerKills:9,seerGood:8,focusPairs:11})
  assert.deepEqual([o.evolution.first.poisonRate,o.evolution.second.poisonRate],[.4,.8])
  assert.deepEqual(board.map(s=>s.model).sort(),GPT_MODELS.toSorted())
  assert.ok(board.every(s=>s.games===10 && s.scores.length===10 && s.effort===(/Terra|Luna/.test(s.model)?'max':'xhigh')))
  assert.deepEqual(board.map(s=>s.model),['GPT-6.2 Astra','GPT-6 Astra','GPT-6.3 Astra','GPT-6.1 Terra',
    'GPT-5.6 Luna','GPT-6 Sol','GPT-6.1 Sol','GPT-6.2 Sol','GPT-6 Luna'])
  assert.ok(board[1].mvp>board[2].mvp && board[1].winRate<board[2].winRate)
  assert.deepEqual(board.map(s=>s.powerScore),[85.4,84.9,84.9,84.7,84.4,84.1,83.9,83.4,82.5])
  assert.deepEqual(board.map(s=>s.rawAvgScore),[85.3,82.8,84.9,83.8,82.9,85,82.6,81.3,80.9])
  assert.deepEqual(board.map(s=>s.balancedScore),[84.6,83,84.1,83.6,83.3,82.7,82.8,81.5,81.6])
  assert.deepEqual(board.map(s=>s.honorBonus),[.8,1.9,.8,1.1,1.1,1.4,1.1,1.9,.9])
  assert.deepEqual(records.find(r=>r.kind==='peak').holders,[{matchNo:2,model:'GPT-6 Astra',role:'狼人'}])
  const luna=board.find(s=>s.model==='GPT-6 Luna')
  assert.deepEqual([luna.wolfGames,luna.svp],[6,3])
  const cover=(await store.listSeries()).find(s=>s.id===id)
  assert.deepEqual(cover.gameIds,games)
  assert.deepEqual(cover.champion,{model:'GPT-6.2 Astra',powerScore:85.4,avgScore:85.4,rawAvgScore:85.3,grade:'A+'})
  assert.deepEqual(cover.mvpLeader,{model:'GPT-6 Astra',mvp:2})
  assert.match(seriesCards([cover]),/10 局 · 564 段原声/)
  assert.match(seriesPanel(detail),/综合 <b>85\.4<\/b> A\+ <small>原始均分 85\.3/)
  assert.match(seriesPanel(detail),/--score:85\.4%.*85\.4<b>A\+<\/b>\s*<small>原始 85\.3/)
  assert.match(seriesPanel(detail),/毒狼 40%[\s\S]*毒狼 80%/)
  t.diagnostic('已读取十局真实导演轨，核对九席 90 次评分与 564 段原声计数')
})

test('后台补配关闭时中止在途请求，只提交已完成的录音，清空等待队列且两局均可续配', async t => {
  const calls=[], events=[]
  const entered = Promise.withResolvers()
  const { app, api, replayRoot } = await theatre(t, {
    ttsClient: {
      async synthesize({gameId,file,text},{signal,outputPath}) {
        calls.push({gameId,file})
        if (calls.length===1) {
          await writeFile(outputPath,voice)
          const sampleRate=voice.readUInt32LE(24)
          return {ok:true,sampleRate,duration:(voice.length-44)/(sampleRate*2),cues:[[0,text]]}
        }
        entered.resolve()
        await new Promise(resolve=>signal.addEventListener('abort',()=>{
          events.push('中止')
          resolve()
        },{once:true}))
        return {ok:false}
      },
      async cancel(game) { events.push(game) },
      async stop() { events.push('关闭') }
    }
  })
  const start = {config,pace:'auto',blindStart:true,postgame:false,memory:false}
  const first = (await api('games',{...start,voice:false,voiceMode:'deferred'})).json
  await app.getActive().done
  await entered.promise
  const next = (await api('games',start)).json
  await app.getActive().done
  const rows = (await api('replays')).json
  assert.equal(rows.find(r=>r.game===first.game).voiceProgress.completed,1)
  assert.match(replayCards(rows),/配音中 1\//)
  assert.match(replayCards(rows),/等待配音/)
  assert.deepEqual((await api('state')).json.voiceQueue.pending,[next.game])
  await app.close()
  assert.deepEqual(events,['中止',first.game,'关闭'])
  assert.deepEqual(calls.map(c=>c.gameId),[first.game,first.game])
  assert.deepEqual(app.state().voiceQueue,{current:null,pending:[]})
  const store = createReplayStore(replayRoot)
  const after = await store.loadReplay(first.game)
  assert.equal(after.meta.voiceStatus,'partial')
  assert.equal(after.meta.voiceProgress.completed,1)
  assert.deepEqual(after.meta.audioFiles,[calls[0].file])
  assert.equal(after.frames[0].audio,'/voice/'+first.game+'/'+calls[0].file)
  assert.equal((await store.loadReplay(next.game)).meta.voiceStatus,'failed')
  for (const {game} of [first,next]) {
    const release = await store.reserve(game)
    await release()
  }
})
