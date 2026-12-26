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
import { connect, preset, project } from '../../web/js/protocol.js'
import { ReplayDirector } from '../../web/js/mock-director.js'
import { timeline, audit } from '../../web/js/debug-studio.js'
import { entryMode, liveAddress, shareAddress, locks, preloadRecording } from '../../web/js/controls.js'
import { hall, setupPanel, healthLamps, sessionPanel, replayCards, profile, report, logPanel } from '../../web/js/panels.js'

const origin = 'http://127.0.0.1:3900'
const config = preset(5)
const voice = await readFile(new URL('../../web/assets/audio/judge-night.wav', import.meta.url))
const secret = '这句话只留在心声轨道'
const providers = ['codex', 'agy', 'codebuddy', 'doubao']

function browser(t) {
  globalThis.location = new URL(origin)
  t.after(() => { delete globalThis.location })
}

test('引导码仅兑换一次，干净入口、受限页和离线调试零管理请求', async t => {
  browser(t)
  let replaced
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
  assert.equal(probe.mock.callCount(),1)
  assert.equal(liveAddress({ links }), links.director)
  assert.equal(liveAddress({ links, blindStart: true }), links.public)
  assert.equal(liveAddress({ links, human: 1 }), links.public)
  assert.doesNotMatch(hall() + setupPanel(config, 0), /data-hall="live"|开启真实 AI 对局/)
  assert.match(hall(true), /真实对局与录像/)
  assert.match(setupPanel(config, 2, 'blind', { pace: 'manual', voice: true }), /手动步进.*自动演播[\s\S]*Ming-3.0 语音[\s\S]*离线演示[\s\S]*开启真实 AI 对局/s)
})

test('同源连接继续返回本席提交函数，断流后排队的旧消息也不消费', async t => {
  browser(t)
  let source, closed = 0
  const original = globalThis.EventSource
  globalThis.EventSource = class {
    constructor(url) { this.url = url; source = this }
    close() { closed++ }
  }
  t.after(() => {
    if (original) globalThis.EventSource = original
    else delete globalThis.EventSource
  })
  const seen = [], status = []
  assert.throws(() => connect('https://elsewhere.invalid/game/events'), /同源/)
  const send = connect('/game/events?s=seat', f => seen.push(f.seq), message => status.push(message))
  source.onopen()
  source.onerror()
  assert.deepEqual(status, ['已连接裁判','等待裁判重连'])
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
      choice: { action: '过' }, note: '本席私记' })
    return new Response(null, { status: 204 })
  })
  await send({ action: '过' }, '本席私记')
  assert.equal(submit.mock.callCount(), 1)
  send.close()
  assert.equal(closed, 1)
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
  get latest() { return JSON.parse(this.chunks.at(-1).toString().match(/^data: (.+)$/m)[1]) }
}

async function invoke(id, { userPrompt }) {
  const { kind, choices } = JSON.parse(userPrompt.split('本次可做\n')[1].split('\n\n')[0])
  const choice = kind === 'speak' ? { action: '发言', text: id + '号想听一听今天的投票理由。' } : choices[0]
  return { data: { choice, monologue: secret } }
}

async function theatre(t, overrides = {}) {
  const replayRoot = await mkdtemp(join(tmpdir(), 'salt-stage3-'))
  const app = createApp({ bootstrapToken:'boot', replayRoot, invoke, measure: () => 0,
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
  assert.equal((await request('/')).status,403)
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

test('根路径管理全链路、主动体检、盲猜未透视接管、双屏权限与终止归档', async t => {
  browser(t)
  const { app, api, request, control } = await theatre(t)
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

test('真实裁判双轨落盘后装入录像，断网逐幕定位、读取 WAV、查卷与终局复盘', async t => {
  const { app, api, request, replayRoot, control } = await theatre(t)
  const launch = (await api('games', { config, voice: true })).json
  const stream = await request(liveAddress(launch))
  for (let i=0;i<100 && !stream.chunks.length;i++) await wait(2)
  assert.ok(stream.latest.observer)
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
    const replay = new ReplayDirector(recording)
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
    assert.equal(await preloadRecording(replay,new AbortController().signal,response.headers['x-replay-session']),0)
    offline = true
    const requests = fetcher.mock.callCount()
    const nights = new Set()
    for (const { index } of steps) {
      const frame = replay.seek(index)
      const view = project(frame, true)
      assert.equal(replay.frame, frame)
      assert.ok(!frame.seat)
      if (view.audio) assert.deepEqual(Buffer.from(await replay.audio.get(view.audio).arrayBuffer()), voice)
      if (!full) {
        assert.ok(!frame.observer && !frame.thoughts && !frame.identities)
        assert.ok(locks(frame, false).view)
        // 离线调试器沿用无夜间语音的旧契约，新增的公开入夜音轨逐字段单独核验。
        if (view.phase==='night') {
          const { audio, cues, ...dark } = view
          assert.equal(audio, '/voice/'+frame.game+'/'+frame.seq+'-0.wav')
          assert.deepEqual(cues, [[0,'天黑了。']])
          assert.ok(audit(frame,dark).isolated)
        } else assert.ok(audit(frame,view).isolated)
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
