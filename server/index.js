import http from 'node:http'
import { networkInterfaces } from 'node:os'
import { AsyncLocalStorage } from 'node:async_hooks'
import { channel } from 'node:diagnostics_channel'
import { open, realpath } from 'node:fs/promises'
import { extname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as cli from './cli/router.js'
import * as speech from './tts-client.js'
import { GameEngine } from './game-engine.js'
import { DirectorPace } from './director-pace.js'
import { token } from './session-hub.js'
import { createReplayStore } from './recorder.js'

const web = fileURLToPath(new URL('../web/', import.meta.url))
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.mp4': 'video/mp4', '.webm': 'video/webm' }

function error(status, message) { throw Object.assign(new Error(message), { status }) }
function send(res, status, data) {
  if (data === undefined) return res.writeHead(status).end()
  const content = Buffer.from(JSON.stringify(data))
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': content.length })
  res.end(content)
}

async function body(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') error(415, '请提交 JSON')
  const chunks = []
  for await (const chunk of req) chunks.push(Buffer.from(chunk))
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

// 只管理本局路由器启动的独立进程组。适配器仍负责在进程关闭后清理临时目录和原子锁。
const scope = new AsyncLocalStorage()
function managedCLI() {
  const events = channel('child_process')
  const running = new Set()
  let stopped = false, closing
  function kill(proc) {
    try { process.kill(-proc.pid, 'SIGKILL') } catch { proc.kill('SIGKILL') }
  }
  function track({ process: proc }) {
    if (scope.getStore() !== running) return
    proc.once('spawn', () => {
      running.add(proc)
      if (stopped) kill(proc)
    })
    proc.once('close', () => running.delete(proc))
  }
  events.subscribe(track)
  const tasks = new Set()
  return {
    invoke(...args) {
      const task = scope.run(running, () => cli.invoke(...args))
      tasks.add(task)
      return task.finally(() => tasks.delete(task))
    },
    stop() {
      if (closing) return closing
      stopped = true
      for (const proc of running) kill(proc)
      return closing = Promise.allSettled(tasks).then(() => events.unsubscribe(track))
    }
  }
}

export function createApp(options = {}) {
  const adminToken = options.adminToken || process.env.ADMIN_TOKEN || token()
  const store = createReplayStore(options.replayRoot)
  const tts = options.ttsClient || speech
  const probe = options.healthCheck || cli.healthCheck
  let active, closed = false, queue = Promise.resolve()
  function serial(work) {
    const result = queue.then(work)
    queue = result.catch(() => {})
    return result
  }

  function state() {
    if (!active) return { status: 'idle', canTakeover: false, links: {} }
    const { engine, status, blindStart, recorder, failure } = active
    const { hub, pace, game } = engine
    const current = hub.channels.public.latest
    const links = hub.links
    const fault = engine.fault
    return { game, status, day: current?.day, phase: current?.phase, alive: current?.alive, human: hub.human,
      pace: pace.state, canTakeover: hub.canTakeover, directorPeeked: hub.directorPeeked, blindStart,
      links, entry: '/?stream=' + encodeURIComponent((blindStart || hub.human ? links.public : links.director) || ''),
      ...(fault && { fault: hub.directorPeeked ? fault : { message: '模型通道故障，等待重试', retryable: true } }),
      ...(failure && { fault: { message: failure, retryable: false } }),
      ...(recorder.failure && { recordingError: '录像写入失败' }) }
  }

  async function stop() {
    if (!active) return
    const session = active
    session.engine.stop()
    session.runner?.stop()
    if (session.status === 'running') {
      session.status = 'stopped'
      await session.recorder.finish()
    } else await session.recorder.flush()
  }

  async function start(data) {
    if (closed) error(409, '服务正在关闭')
    for (const key of ['voice', 'preview', 'blindStart']) {
      if (data[key] !== undefined && typeof data[key] !== 'boolean') error(400, '开局选项须为布尔值')
    }
    if (data.config !== undefined && (!data.config || typeof data.config !== 'object' || Array.isArray(data.config))) {
      error(400, '板子格式无效')
    }
    const pace = new DirectorPace({ mode: data.pace, speed: data.speed, measure: options.measure })
    let recorder, runner
    const engine = new GameEngine({ config: data.config, seed: data.seed, human: data.human,
      voice: data.voice, preview: data.preview, pace, ttsClient: tts,
      invoke: options.invoke || ((...args) => runner.invoke(...args)),
      audioPath: store.resolveAudioPath, onFrame: (view, frame) => recorder.record(view, frame) })
    recorder = await store.start({ game: engine.game, config: engine.config, human: engine.hub.human })
    active?.engine.hub.carryPublic(engine.hub)
    await stop()
    if (!options.invoke) runner = managedCLI()
    const session = active = { engine, recorder, runner, status: 'running', blindStart: !!data.blindStart }
    session.done = engine.run().then(async frame => {
      if (!frame || session.status !== 'running') return
      session.status = 'ended'
      await recorder.finish()
    }).catch(async () => {
      session.failure = '对局或录像服务发生异常'
      session.status = 'failed'
      engine.stop()
      await recorder.finish('failed').catch(() => {})
    }).finally(() => runner?.stop())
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
    return state()
  }

  async function handle(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'same-origin')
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
    if (headers.origin && headers.origin !== url.origin ||
        headers['sec-fetch-site'] && !['same-origin','none'].includes(headers['sec-fetch-site']) ||
        referer && referer.origin !== url.origin) error(403, '仅接受同源请求')

    if (path === '/game/events') {
      const hub = active?.engine.hub
      const key = query.has('s') ? query.get('s') : cookie.arena_stream
      const view = hub?.authorize(key)
      if (!view) error(403, '无效的观演凭证')
      if (get) {
        if (query.has('s')) res.setHeader('Set-Cookie', 'arena_stream=' + key + '; Path=/game/events; HttpOnly; SameSite=Strict')
        hub.subscribe(key, res)
        return
      }
      if (!post) error(405, '请求方式无效')
      if (view !== 'seat' || headers.origin !== url.origin) error(403, '仅限本席同源提交')
      const data = await body(req)
      return send(res, hub.submit(key, data))
    }

    if (path.startsWith('/api/')) {
      const supplied = headers['x-admin-token'] ?? cookie.arena_admin
      if (supplied !== adminToken || query.has('s') || query.has('stream') || referer && restricted(referer)) {
        error(403, '需要管理权限')
      }
      if (!get && !headers['x-admin-token'] && headers.origin !== url.origin) error(403, '仅接受同源管理指令')
      if (path === '/api/session' && get) return send(res, 200, { admin: true, status: active?.status || 'idle' })
      if (path === '/api/state' && get) return send(res, 200, { ...state(), lanOrigins: lanOrigins(req, url) })
      if (path === '/api/health' && get) {
        const [providers, voice] = await Promise.all([probe({ activeProbe: query.get('active') === '1' }), tts.health()])
        return send(res, 200, { cli: providers, tts: { model: 'Ming-3.0', ...voice }, lanOrigins: lanOrigins(req, url),
          active: active ? { game: active.engine.game, status: active.status } : null })
      }
      if (post && ['/api/games','/api/director/control','/api/takeover'].includes(path)) {
        const data = await body(req)
        const result = await serial(() => {
          if (path === '/api/games') return start(data)
          if (path === '/api/director/control') return control(data)
          const seat = active?.engine.hub.takeover(data.seat)
          if (!seat) error(409, '当前不可接管该席')
          return { ...state(), seat }
        })
        return send(res, path === '/api/games' ? 201 : 200, result)
      }
      if (path === '/api/replays' && get) {
        await active?.recorder.flush()
        const rows = await store.listReplays()
        for (const row of rows) if (row.status === 'running') delete row.frames.director
        return send(res, 200, rows)
      }
      const replay = /^\/api\/replays\/([^/]+)$/.exec(path)
      if (replay) {
        const id = replay[1]
        const view = query.get('view') ?? 'public'
        if (method === 'DELETE') {
          await serial(async () => {
            if (active?.engine.game === id) {
              if (active.status === 'running') error(409, '当前录像尚未结束')
              await stop()
              active = undefined
            }
            await store.deleteReplay(id)
          })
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
          return send(res, 200, replay)
        }
      }
      error(404, '接口不存在')
    }

    if (!get && method !== 'HEAD') error(405, '请求方式无效')
    if (path.startsWith('/voice/')) {
      const match = /^\/voice\/([^/]+)\/([^/]+)$/.exec(path)
      if (!match) error(404, '录音不存在')
      const [, game, file] = match
      const released = active?.engine.game === game ? active.recorder.audio : undefined
      return serveFile(req, res, await store.audioFile(game, file, released), true)
    }
    const entry = path === '/' || path === '/index.html'
    const file = await realpath(join(web, entry ? 'index.html' : path))
    if (!file.startsWith((await realpath(web)) + sep)) error(403, '路径无效')
    if (get && entry && !url.search && local(req, url) && !(referer && restricted(referer))) {
      res.setHeader('Set-Cookie', 'arena_admin=' + adminToken + '; Path=/api; HttpOnly; SameSite=Strict')
    }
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
    try { await serial(stop) } finally { await Promise.all([active?.runner?.stop(), tts.stop?.()]) }
  }
  return Object.assign(app, { handler: app, adminToken, store, state, close,
    getActive: () => active, start: data => serial(() => start(data)), control: data => serial(() => control(data)) })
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

if (import.meta.main) {
  const server = createServer()
  const host = process.env.HOST || '127.0.0.1'
  const port = Number(process.env.PORT || 3900)
  server.listen(port, host, () => {
    console.log('裁判已启动 http://' + host + ':' + server.address().port)
    if (process.env.WEREWOLF_TTS_DISABLED !== '1') speech.health().catch(() => {})
  })
  let stopping = false
  async function shutdown() {
    if (stopping) return
    stopping = true
    try { await server.shutdown() } catch { process.exitCode = 1 }
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}
