import http from 'node:http'
import { networkInterfaces } from 'node:os'
import { writeSync } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveVoiceMode } from '../web/js/protocol.js'
import * as cli from './cli/router.js'
import * as speech from './tts-client.js'
import { cleanupOrphans } from './cli/common.js'
import { GameEngine } from './game-engine.js'
import { DirectorPace } from './director-pace.js'
import { token } from './session-hub.js'
import { createReplayStore } from './recorder.js'
import { createSeriesStore } from './series-store.js'
import { createModelMemory } from './model-memory.js'
import { rememberPostgame, runPostgameForReplay } from './postgame-backfill.js'
import { runVoiceBackfill } from './voice-backfill.js'

const startupToken = process.env.ADMIN_TOKEN
const startupBoot = process.env.ADMIN_BOOTSTRAP_TOKEN
delete process.env.ADMIN_TOKEN
delete process.env.ADMIN_BOOTSTRAP_TOKEN

const web = fileURLToPath(new URL('../web/', import.meta.url))
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.mp4': 'video/mp4', '.webm': 'video/webm' }

function error(status, message) { throw Object.assign(new Error(message), { status }) }
function send(res, status, data) {
  if (data === undefined) return res.writeHead(status).end()
  const content = Buffer.from(JSON.stringify(data))
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': content.length })
  res.end(content)
}

async function body(req, optional = false) {
  if (optional && !req.headers['content-type'] && !req.headers['transfer-encoding'] && !Number(req.headers['content-length'])) return {}
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') error(415, '请提交 JSON')
  const chunks = []
  let size = 0
  const limit = 256 * 1024
  if (Number(req.headers['content-length']) > limit) {
    req.resume()
    error(413, '请求正文过大')
  }
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += Buffer.byteLength(chunk)
    if (size > limit) {
      req.resume()
      error(413, '请求正文过大')
    }
    chunks.push(Buffer.from(chunk))
  }
  if (optional && !size) return {}
  let data
  try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { error(400, '请求正文格式无效') }
  if (!data || typeof data !== 'object' || Array.isArray(data)) error(400, '请求正文须为对象')
  return data
}

function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map(item => item.trim().split('=')))
}

function local(req, url) {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket?.remoteAddress) &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
}

function restricted(url) {
  return ['s', 'stream', 'seat', 'public', 'view'].some(k => url.searchParams.has(k))
}

function lanOrigins(req, url) {
  const address = req.socket.server?.address()
  if ((address?.address ?? process.env.HOST) !== '0.0.0.0') return []
  const port = address?.port || url.port || 80
  return [...new Set(Object.values(networkInterfaces()).flat()
    .filter(item => !item.internal && item.family === 'IPv4')
    .map(item => 'http://' + item.address + ':' + port))]
}

async function serveFile(req, res, path, range = false) {
  const file = await open(path, 'r')
  try {
    const stat = await file.stat()
    if (!stat.isFile()) error(404, '文件不存在')
    const { size } = stat
    let start = 0, end = size - 1, status = 200
    if (range) res.setHeader('Accept-Ranges', 'bytes')
    if (range && req.headers.range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range)
      if (!match || !(match[1] || match[2])) start = size
      else if (!match[1]) start = Math.max(0, size - Number(match[2]))
      else {
        start = Number(match[1])
        if (match[2]) end = Math.min(end, Number(match[2]))
      }
      if (start > end || start >= size) {
        res.setHeader('Content-Range', 'bytes */' + size)
        return send(res, 416)
      }
      status = 206
      res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
    }
    res.writeHead(status, { 'Content-Type': types[extname(path)] || 'application/octet-stream',
      'Content-Length': end - start + 1 })
    if (req.method !== 'HEAD' && size) {
      for await (const chunk of file.createReadStream({ start, end, autoClose: false })) {
        if (res.destroyed) break
        if (!res.write(chunk)) {
          await new Promise(resolve => {
            function next() {
              res.off('drain', next)
              res.off('close', next)
              resolve()
            }
            res.once('drain', next).once('close', next)
          })
        }
      }
    }
    res.end()
  } finally { await file.close() }
}

export function createApp(options = {}) {
  const adminToken = options.adminToken || startupToken || token()
  let bootstrapToken = options.bootstrapToken || startupBoot || token()
  let session
  const replaySessions = new Map()
  const store = createReplayStore(options.replayRoot)
  const modelMemory = options.modelMemory || createModelMemory(options)
  const seriesStore = createSeriesStore(store, { modelMemory, roster: cli.roster })
  const backfills = new Map()
  const client = options.ttsClient || speech.createTTSClient(store.root)
  // 实时播报、补跑复盘与后台任务共用一个推理入口，逐条让出，不锁住整局。
  let synthesis = Promise.resolve()
  const tts = {
    cancel: game => client.cancel?.(game),
    synthesize(data, options) {
      const { signal } = options
      const waiting = Promise.withResolvers()
      const abort = () => waiting.reject(signal.reason)
      signal?.addEventListener('abort', abort, { once: true })
      const task = synthesis.then(() => {
        signal?.removeEventListener('abort', abort)
        signal?.throwIfAborted()
        return client.synthesize(data, options)
      })
      synthesis = task.catch(() => {})
      return Promise.race([task, waiting.promise])
    }
  }
  const probe = options.healthCheck || cli.healthCheck
  const lifetime = new AbortController()
  const probes = new Set()
  const listeners = new Set()
  function observe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
  async function health(activeProbe = false) {
    const checking = probe({ activeProbe, signal: lifetime.signal })
    probes.add(checking)
    try {
      const [providers, voice] = await Promise.all([checking, client.health({ start: activeProbe, signal: lifetime.signal })])
      return { cli: providers, tts: { model: 'Qwen3-TTS-1.7B-Base', ...voice } }
    } finally { probes.delete(checking) }
  }
  const ready = Promise.all([store.recover(), cleanupOrphans().catch(() => console.warn('未能清理遗留会话目录'))])
  let active, closed = false, queue = ready.catch(() => {})
  function serial(work) {
    const result = queue.then(work)
    queue = result.catch(() => {})
    return result
  }

  const voiceJobs = new Map()
  let voiceTail = Promise.resolve(), currentVoice
  function voiceQueue() {
    return { current: currentVoice ? { ...currentVoice } : null,
      pending: [...voiceJobs.keys()].filter(id => id !== currentVoice?.game) }
  }

  async function enqueueVoice(game, force = false, automatic = false) {
    if (typeof force !== 'boolean') error(400, '强制重配选项须为布尔值')
    if (closed || voiceJobs.has(game) || backfills.has(game) || !automatic &&
        active?.engine.game === game && active.status === 'running') error(409, '这局正在进行、复盘或配音')
    const previous = await store.voiceMetadata(game)
    const release = await store.reserve(game)
    try {
      if (!automatic) await store.updateVoice(game, { voiceStatus: 'pending',
        ...(force && { voiceProgress: { completed: 0, total: previous.voiceProgress?.total || 0, skipped: 0, force } }) })
    } catch (err) { await release(); throw err }
    const job = { game, force, completed: 0, total: 0, skipped: 0 }
    voiceJobs.set(game, job)
    voiceTail = voiceTail.then(async () => {
      if (closed) {
        await store.updateVoice(game, { voiceStatus: !force && previous.voiceProgress?.completed ? 'partial' : 'failed' })
        return
      }
      currentVoice = job
      const { meta } = await runVoiceBackfill(game, { store, force, reserved: true,
        ttsClient: tts, signal: lifetime.signal,
        onProgress: ({completed,total,skipped}) => Object.assign(job, {completed,total,skipped}) })
      // 十二席正式局只有在补配后的复读验收通过时才具备写入经验的资格。
      if (meta.auditVersion && !previous.audit?.ok && meta.audit?.ok && meta.memory !== false) {
        const end = (await store.loadReplay(game)).frames.at(-1)
        try { rememberPostgame(modelMemory, end, end.postgame, meta.endedAt, meta) }
        catch { console.warn('配音已完成，但经验库写入失败') }
      }
      for (const listener of listeners) listener.voiced?.(game)
    }).catch(() => {
      if (!closed) console.warn('后台配音未完成，可从检查点续配', game)
    }).finally(async () => {
      if (active?.engine.game === game) {
        const meta = await store.voiceMetadata(game).catch(() => null)
        if (meta) Object.assign(active.recorder.meta, meta)
      }
      await release().catch(() => console.warn('配音写锁未释放', game))
      voiceJobs.delete(game)
      currentVoice = undefined
    })
    return { game, voiceStatus: 'pending' }
  }

  function state() {
    if (!active) return { status: 'idle', canTakeover: false, links: {}, voiceQueue: voiceQueue() }
    const { engine, status, blindStart, recorder, failure } = active
    const { hub, pace, game } = engine
    const current = hub.channels.public.latest
    const links = hub.links
    const fault = engine.fault
    return { game, status, voiceMode: engine.voiceMode, voiceQueue: voiceQueue(),
      day: current?.day, phase: current?.phase, alive: current?.alive, human: hub.human,
      directorExpected: hub.directorExpected, directorConnected: hub.directorConnected,
      pace: pace.state, canTakeover: hub.canTakeover, directorPeeked: hub.directorPeeked, blindStart,
      links, entry: '/?stream=' + encodeURIComponent((blindStart || hub.human ? links.public : links.director) || ''),
      ...(fault && { fault: hub.directorPeeked ? fault : { message: '模型通道故障，等待重试', retryable: true } }),
      ...(failure && { fault: { message: failure, retryable: false } }),
      recordingError: recorder.failure ? '录像写入失败' : engine.archiveError || engine.memoryError ||
        (!voiceJobs.has(game) && recorder.meta.audit?.ok === false ? '本局未通过完赛验收，请在本机核对录像审计结果' : undefined) }
  }

  async function stop() {
    if (!active) return
    const session = active
    await session.engine.stop()
    await session.done
    if (session.status === 'running') {
      await session.recorder.finish('stopped')
      session.status = 'stopped'
    } else await session.recorder.flush()
  }

  async function start(data) {
    await ready
    if (closed) error(409, '服务正在关闭')
    if ('seed' in data || 'preview' in data) error(400, '正式对局不接受演练选项')
    for (const key of ['voice', 'blindStart', 'memory', 'postgame', 'persistentSession', 'strictFog', 'strictModelOnly']) {
      if (data[key] !== undefined && typeof data[key] !== 'boolean') error(400, '开局选项须为布尔值')
    }
    if (data.config !== undefined && (!data.config || typeof data.config !== 'object' || Array.isArray(data.config))) {
      error(400, '板子格式无效')
    }
    const voiceMode = resolveVoiceMode(data)
    const pace = new DirectorPace({ mode: data.pace, speed: data.speed,
      measure: options.measure ?? (voiceMode === 'deferred' ? () => 0 : undefined) })
    let recorder
    const createEngine = options.createEngine || (options => new GameEngine(options))
    const engine = createEngine({ config: data.config, human: data.human, directorExpected: !data.blindStart,
      voiceMode, pace, ttsClient: tts, invoke: options.invoke,
      memory: data.memory, postgame: data.postgame, modelMemory, effort: data.effort, persistentSession: data.persistentSession,
      strictFog: data.strictFog, strictModelOnly: data.strictModelOnly, deferMemory: true,
      archiveDecisions: decisions => recorder.archiveDecisions(decisions),
      audioPath: store.resolveAudioPath, onFrame: (view, frame) => {
        recorder.record(view, frame)
        for (const listener of listeners) listener.frame(view, frame)
      } })
    recorder = await store.start({ game: engine.game, config: engine.config, human: engine.hub.human, memory: engine.useMemory,
      voiceMode, effectiveEffort: engine.effort, persistentSession: engine.persistentSession,
      strictFog: engine.strictFog, strictModelOnly: engine.strictModelOnly })
    try { await stop() } catch (error) {
      await recorder.finish('failed')
      throw error
    }
    const session = active = { engine, recorder, status: 'running', blindStart: !!data.blindStart }
    for (const listener of listeners) listener.started(engine)
    session.done = engine.run().then(async frame => {
      if (!frame) return
      if (frame.phase !== 'end') throw new Error('对局未完成')
      await recorder.finish('ended')
      if (!recorder.meta.auditVersion || recorder.meta.audit?.ok) engine.saveMemory(frame)
      if (voiceMode === 'deferred') {
        if (closed || engine.stopped) await store.updateVoice(engine.game, { voiceStatus: 'failed' })
        else await enqueueVoice(engine.game, false, true).catch(() => console.warn('文字录像已保存，配音未入队', engine.game))
      }
      session.status = 'ended'
      for (const listener of listeners) listener.ended(engine.game)
    }).catch(async () => {
      session.failure = '对局或录像服务发生异常'
      await engine.stop()
      await recorder.finish('failed').catch(() => {})
      session.status = 'failed'
    })
    return state()
  }

  async function control({ action, speed }) {
    if (!active) error(409, '尚未开局')
    const { engine, status } = active
    const { pace } = engine
    if (action === 'stop') await stop()
    else if (status !== 'running') error(409, '本局已经结束')
    else if (action === 'step') pace.step()
    else if (action === 'manual') pace.setMode('manual')
    else if (action === 'auto') { pace.setMode('auto'); pace.resume() }
    else if (action === 'pause') pace.pause()
    else if (action === 'resume') pace.resume()
    else if (action === 'speed') pace.setSpeed(speed)
    else if (action === 'retry') {
      if (!engine.retry()) error(409, '当前没有待重试的故障')
    } else error(400, '未知导演指令')
    engine.hub.setPace(pace.state)
    return state()
  }

  function deleteReplay(id) {
    return serial(async () => {
      if (backfills.has(id) || voiceJobs.has(id)) error(409, '这局正在复盘或配音')
      if (active?.engine.game === id) {
        if (active.status === 'running') error(409, '当前录像尚未结束')
        await stop()
        active = undefined
      }
      replaySessions.delete(id)
      await store.deleteReplay(id)
    })
  }

  async function backfillReplay(id) {
    let warning
    const job = await serial(() => {
      if (closed || backfills.has(id) || voiceJobs.has(id) || active?.engine.game === id && active.status === 'running') {
        error(409, '这局仍在进行或正在复盘')
      }
      const task = runPostgameForReplay(id, { store, modelMemory, invoke: options.invoke,
        ttsClient: tts, signal: lifetime.signal, onMemoryError: message => { warning = message } })
      backfills.set(id, task)
      return { task }
    })
    try {
      const postgame = await job.task
      const meta = await store.voiceMetadata(id)
      if (active?.engine.game === id) {
        Object.assign(active.recorder.meta, meta)
        for (const item of postgame) if (item.audio) active.recorder.audio.add(item.audio)
        active.engine.hub.publishPostgame(postgame, false)
      }
      if (!closed && meta.voiceMode === 'deferred') {
        backfills.delete(id)
        await serial(() => enqueueVoice(id, false, true))
      }
      return { game: id, postgameCount: postgame.length, postgame, warning }
    } finally { backfills.delete(id) }
  }

  async function handle(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    const { method, headers } = req
    const raw = req.url.split('?')[0]
    if (!raw.startsWith('/') || raw.startsWith('//') || !headers.host) error(400, '请求路径无效')
    const path = decodeURIComponent(raw)
    if (path.includes('\\') || path.includes('\0') || path.split('/').includes('..')) error(403, '路径无效')
    const base = (req.socket?.encrypted ? 'https://' : 'http://') + headers.host
    const url = new URL(req.url, base)
    const query = url.searchParams
    const get = method === 'GET'
    const post = method === 'POST'
    const cookie = cookies(req)
    const referer = headers.referer && new URL(headers.referer, base)
    // 允许从外部应用/聊天窗点击顶层链接导航进入页面，但对 iframe、API、事件流、音频与写请求仍严守同源。
    const topNav = get && (path === '/' || path === '/index.html') &&
      (!headers['sec-fetch-mode'] || headers['sec-fetch-mode'] === 'navigate') &&
      (!headers['sec-fetch-dest'] || headers['sec-fetch-dest'] === 'document')
    if (headers.origin && headers.origin !== url.origin ||
        !topNav && (headers['sec-fetch-site'] && !['same-origin','none'].includes(headers['sec-fetch-site']) ||
        referer && referer.origin !== url.origin)) error(403, '仅接受同源请求')

    res.setHeader('Referrer-Policy', query.has('boot') ? 'no-referrer' : 'same-origin')
    if (path === '/game/events') {
      const hub = active?.engine.hub
      const key = query.get('s')
      const view = hub?.authorize(key)
      if (!view) error(403, '无效的观演凭证')
      if (get) {
        hub.subscribe(key, res)
        return
      }
      if (!post) error(405, '请求方式无效')
      if (view !== 'seat' || headers.origin !== url.origin) error(403, '仅限本席同源提交')
      const data = await body(req)
      return send(res, hub.submit(key, data))
    }

    if (path.startsWith('/api/')) {
      if (!local(req, url) || headers['sec-fetch-mode'] === 'navigate' || query.has('s') || query.has('stream') ||
          referer && restricted(referer)) error(403, '需要本机导演授权')
      if (!get && headers.origin !== url.origin) error(403, '仅接受同源管理指令')
      if (post && path === '/api/auth/bootstrap') {
        const data = await body(req)
        if (!bootstrapToken || data.bootstrapToken !== bootstrapToken) error(403, '引导码无效或已使用')
        bootstrapToken = undefined
        session = { id: token(), csrfToken: token() }
        res.setHeader('Set-Cookie', 'arena_admin=' + session.id + '; Path=/api; HttpOnly; SameSite=Strict')
        return send(res, 200, { csrfToken: session.csrfToken })
      }
      const launcher = get && path === '/api/health' && headers['x-admin-token'] === adminToken
      if (!launcher && (!session || cookie.arena_admin !== session.id ||
          headers['x-admin-session'] !== session.csrfToken)) error(403, '需要管理权限')
      await ready
      if (path === '/api/session' && get) return send(res, 200, { admin: true, status: active?.status || 'idle' })
      if (path === '/api/memory') {
        if (get) return send(res, 200, modelMemory.listAllMemory())
        if (method === 'DELETE') {
          modelMemory.clearMemory(query.get('model') ?? undefined)
          return send(res, 204)
        }
      }
      if (path === '/api/state' && get) return send(res, 200, { ...state(), lanOrigins: lanOrigins(req, url) })
      if (path === '/api/health' && get || path === '/api/health/probe' && post) {
        if (post) await body(req)
        return send(res, 200, { ...await health(post), lanOrigins: lanOrigins(req, url),
          active: active ? { game: active.engine.game, status: active.status } : null })
      }
      const launch = path === '/api/games' || path === '/api/game'
      if (post && (launch || ['/api/director/control','/api/takeover'].includes(path))) {
        const data = await body(req)
        const result = await serial(() => {
          if ('expectedGame' in data && data.expectedGame !== (active?.engine.game ?? null)) error(409, '对局已变更')
          if (launch) return start(data)
          if (path === '/api/director/control') return control(data)
          const seat = active?.engine.hub.takeover(data.seat)
          if (!seat) error(409, '当前不可接管该席')
          active.recorder.takeover(data.seat)
          return { ...state(), seat }
        })
        return send(res, launch ? 201 : 200, result)
      }
      if (get && path === '/api/series') return send(res, 200, await seriesStore.listSeries())
      const series = /^\/api\/series\/([^/]+)$/.exec(path)
      if (get && series) {
        const detail = await seriesStore.loadSeries(series[1])
        if (!detail) error(404, '合集不存在')
        return send(res, 200, detail)
      }
      if (path === '/api/replays' && get) {
        await active?.recorder.flush()
        const rows = await store.listReplays()
        for (const row of rows) {
          if (row.status === 'running') delete row.frames.director
          if (row.game === currentVoice?.game && row.voiceStatus === 'running') {
            const { completed, total, skipped } = currentVoice
            row.voiceProgress = { completed, total, skipped }
          }
        }
        return send(res, 200, rows)
      }
      const voiceBackfill = /^\/api\/replays\/([^/]+)\/voice-backfill$/.exec(path)
      if (post && voiceBackfill) {
        const data = await body(req, true)
        if (Object.keys(data).some(key => key !== 'force')) error(400, '配音选项无效')
        return send(res, 202, await serial(() => enqueueVoice(voiceBackfill[1], data.force)))
      }
      const backfill = /^\/api\/replays\/([^/]+)\/postgame$/.exec(path)
      if (post && backfill) {
        const id = backfill[1]
        if (headers['transfer-encoding'] || Number(headers['content-length'])) await body(req)
        return send(res, 200, await backfillReplay(id))
      }
      const replay = /^\/api\/replays\/([^/]+)$/.exec(path)
      if (replay) {
        const id = replay[1]
        const view = query.get('view') ?? 'public'
        if (method === 'DELETE') {
          await deleteReplay(id)
          return send(res, 204)
        }
        if (get) {
          if (active?.engine.game === id) {
            if (active.status === 'running' && view === 'director') error(403, '进行中的全知内容仅限导演流')
            await active.recorder.flush()
          }
          const replay = await store.loadReplay(id, view)
          if (replay.meta.status === 'running') {
            if (view === 'director') error(403, '进行中的全知内容仅限导演流')
            delete replay.meta.frames.director
          }
          if (view === 'director') {
            // 真人局归档保留双轨供裁判复盘，观演端只交付共屏轨。
            if (replay.meta.hasHuman || replay.meta.human) return send(res, 200, await store.loadReplay(id, 'public'))
            const key = token()
            const audio = new Set(replay.frames.map(f => f.observer?.audio).filter(Boolean))
            replaySessions.set(id, { key, audio })
            res.setHeader('X-Replay-Session', key)
          }
          return send(res, 200, replay)
        }
      }
      error(404, '接口不存在')
    }

    if (!get && method !== 'HEAD') error(405, '请求方式无效')
    // 正式裁判明确使用本机模式，白板配置只由便携目录提供。
    if (path === '/cloud-config.json') return send(res, 200, {})
    if (path.startsWith('/voice/')) {
      const match = /^\/voice\/([^/]+)\/([^/]+)$/.exec(path)
      if (!match) error(404, '录音不存在')
      const [, game, file] = match
      const current = active?.engine.game === game ? active : undefined
      let released = current?.status === 'running' ? current.recorder.audio : undefined
      if (file.startsWith('d-')) {
        if (current?.status === 'running') {
          const hub = current.engine.hub
          if (hub.authorize(query.get('s')) !== 'director' || !hub.directorConnected || !hub.directorPeeked) error(403, '需要本局导演流')
          released = current.recorder.directorAudio
        } else {
          const grant = replaySessions.get(game)
          if (!grant || headers['x-replay-session'] !== grant.key || query.has('s') ||
              !local(req, url) || referer && restricted(referer)) error(403, '需要全知回放授权')
          released = grant.audio
        }
      }
      return serveFile(req, res, await store.audioFile(game, file, released), true)
    }
    const entry = path === '/' || path === '/index.html'
    const resource = entry ? 'index.html' : path.slice(1)
    if (!entry && resource !== 'salt-lake.css' && !/^js\/[\w-]+\.js$/.test(resource) &&
        !/^assets\/(?:art|fx|audio)\/[\w.-]+\.(?:json|webp|wav|m4a)$/.test(resource)) error(404, '资源不存在')
    const file = await realpath(join(web, resource))
    if (file !== (await realpath(web)) + sep + resource) error(403, '路径无效')
    if (entry && query.has('boot') && (!local(req, url) || !bootstrapToken || query.size !== 1 ||
        query.get('boot') !== bootstrapToken)) error(403, '导演入口无效或已使用')
    return serveFile(req, res, file)
  }

  const app = async (req, res) => {
    try { await handle(req, res) } catch (err) {
      if (res.headersSent) return res.destroy()
      const code = err.status || (['ENOENT','ENOTDIR'].includes(err.code) ? 404 :
        err instanceof RangeError || err instanceof URIError || err.code === 'ERR_INVALID_URL' ? 400 : 500)
      send(res, code, { error: code === 500 ? '服务器内部错误' : code === 404 ? '资源不存在' : err.message })
    }
  }
  async function close() {
    closed = true
    lifetime.abort()
    try { await serial(stop) } finally {
      await Promise.allSettled([...probes, ...backfills.values(), voiceTail, currentVoice && tts.cancel(currentVoice.game)])
      await client.stop?.()
    }
  }
  function managed(action, data) {
    return serial(() => {
      if ('expectedGame' in data && data.expectedGame !== (active?.engine.game ?? null)) error(409, '对局已变更')
      return action(data)
    })
  }
  return Object.assign(app, { handler: app, store, seriesStore, modelMemory, deleteReplay, backfillReplay,
    observe, health, state, close, ready,
    login: port => 'http://127.0.0.1:' + port + '/?boot=' + encodeURIComponent(bootstrapToken),
    warmup: () => client.health(),
    getActive: () => active, start: data => managed(start, data), control: data => managed(control, data) })
}

export function createServer(options = {}) {
  const app = createApp(options)
  const server = http.createServer(app)
  async function shutdown() {
    const closed = new Promise(resolve => server.close(resolve))
    server.closeAllConnections()
    await Promise.all([closed, app.close()])
  }
  return Object.assign(server, { app, shutdown })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createServer()
  const host = process.env.HOST || '127.0.0.1'
  const port = Number(process.env.PORT || 3900)
  server.listen(port, host, () => {
    if (process.env.ARENA_NOTIFY_FD === '3') writeSync(3, 'ready')
    console.log('裁判已启动 http://' + host + ':' + server.address().port)
    console.log('本机一次性导演入口 ' + server.app.login(server.address().port))
  })
  let stopping = false
  async function shutdown() {
    if (stopping) return
    stopping = true
    setTimeout(() => process.exit(1), 15000).unref()
    try { await server.shutdown() } catch { process.exitCode = 1 }
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}
