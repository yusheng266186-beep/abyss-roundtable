import { createServer } from 'node:http'
import { createHash, createHmac, timingSafeEqual, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { createCosClient } from '../cos-v5.js'
import { base32Decode, matchingTotpCounter, TOTP_STEP_MS, TOTP_REPLAY_TTL_MS } from '../totp.js'
import { audioKey, audioPaths, commandData, origins, pick, publicFrame, publicMeta, publicSeries, staticAssetKey, validId } from './contract.js'

const digest = text => createHash('sha256').update(text).digest()
const equal = (a, b) => timingSafeEqual(digest(a), digest(b))
const lifetime = 12 * 3600000
const assetTtl = 43200

function fail(status, message) { throw Object.assign(Error(message), { status }) }
function id(value) {
  if (!validId(value)) fail(400, '编号无效')
  return value
}
async function body(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') fail(415, '请提交 JSON')
  const chunks = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    if ((size += Buffer.byteLength(chunk)) > 16384) {
      req.resume()
      fail(413, '请求过大')
    }
    chunks.push(Buffer.from(chunk))
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks))
    if (data && typeof data === 'object' && !Array.isArray(data)) return data
  } catch { /* 不回显动态码或请求原文 */ }
  fail(400, '请求格式无效')
}

function allowed(origin, rules) {
  if (!origin) return true
  if (!/^https?:\/\/[a-z\d.-]+(?::\d{1,5})?$/i.test(origin)) return false
  return rules.some(rule => rule === origin || rule.endsWith(':*') && rule.slice(0,-2) === origin.replace(/:\d+$/, ''))
}

export function createCloudGateway({ cos, env = process.env, teacherTotpSecret = env.TEACHER_TOTP_SECRET,
  sessionSecret, allowedOrigins = origins([]),
  prefix = 'arena/', now = Date.now }) {
  if (!cos || !teacherTotpSecret || !sessionSecret) throw Error('中继配置不完整')
  base32Decode(teacherTotpSecret)
  const sign = payload => createHmac('sha256', sessionSecret).update(payload).digest('base64url')
  const failures = new Map()
  const consumedCounters = new Map()
  const read = key => cos.getJson(prefix + key)
  async function consume(counter, time) {
    for (const [step, expiry] of consumedCounters) {
      if (expiry <= time) consumedCounters.delete(step)
    }
    if (consumedCounters.has(counter)) return false
    const key = prefix + 'control/totp/' + counter + '.json'
    const expiresAt = counter * TOTP_STEP_MS + TOTP_REPLAY_TTL_MS
    // 首次异步读取前先占位。不同实例可能同时读到空值，最终由条件写入裁决。
    consumedCounters.set(counter, expiresAt)
    try {
      if (await cos.headObject(key)) return false
      await cos.putJson(key, { counter, usedAt: time, expiresAt }, { ifNoneMatch: '*' })
      return true
    } catch (error) {
      if (error.statusCode === 412 || error.code === 'PreconditionFailed' || error.code === 'FileAlreadyExists') return false
      consumedCounters.delete(counter)
      fail(502, '中继服务暂时不可用')
    }
  }
  async function unlock(code, address) {
    const time = now()
    if (failures.get(address)?.until > time) fail(429, '请稍后再试')
    const cleanCode = typeof code === 'string' ? code.replace(/[\s-]/g, '') : ''
    const counter = matchingTotpCounter(cleanCode, teacherTotpSecret, time)
    if (counter === null || !await consume(counter, time)) {
      const attempt = failures.get(address)
      const count = attempt && !attempt.until ? attempt.count + 1 : 1
      if (!attempt && failures.size >= 4096) failures.delete(failures.keys().next().value)
      failures.set(address, { count, until: count >= 5 ? time + 30000 : 0 })
      fail(403, counter === null ? '老师动态码无效或已过期' : '该组动态码已使用，请等待下一组')
    }
    failures.delete(address)
    const expiresAt = time + lifetime
    const payload = expiresAt + '.' + randomUUID()
    return { token: payload + '.' + sign(payload), expiresAt }
  }
  function verify(header) {
    const match = /^Bearer (\d+)\.([\da-f-]{36})\.([\w-]{43})$/.exec(header)
    if (!match || !equal(sign(match[1] + '.' + match[2]), match[3]) || +match[1] <= now()) fail(403, '请先解锁老师遥控')
    return +match[1]
  }
  async function state(teacher) {
    const data = await read('live/state.json') || { status: 'idle', publicSeq: 0, directorSeq: 0 }
    const at = typeof data.heartbeatAt === 'number' ? data.heartbeatAt : Date.parse(data.heartbeatAt)
    const age = now() - at
    const online = data.online !== false && age >= -5000 && age <= 45000
    if (teacher) return { ...data, online }
    const fields = pick(data, ['status','game','day','phase','publicSeq','heartbeatAt'])
    return { ...fields, online, pace: pick(data.pace, ['mode','paused','speed','stopped']) }
  }
  function audioUrls(game, paths, director) {
    const urls = {}
    for (const path of paths) {
      const key = audioKey(game, path, director)
      if (key) urls[path] = cos.presignGet(prefix + key)
    }
    return urls
  }
  async function staticAssets() {
    const index = await read('static-assets/index.json')
    if (!index) fail(404, '静态素材尚未同步')
    if (index.version !== 1 || !Array.isArray(index.files) ||
        index.files.some(file => !file?.key || file.key !== staticAssetKey(file.path))) {
      fail(502, '静态素材索引无效')
    }
    const expiresAt = now() + assetTtl * 1000
    const assets = Object.fromEntries(index.files.map(({ path, key }) => [path, cos.presignGet(prefix + key, assetTtl)]))
    return { assets, expiresAt }
  }
  async function poll(teacher, view, params) {
    const game = id(params.get('game'))
    const after = Number(params.get('after') ?? 0)
    if (!Number.isSafeInteger(after) || after < 0) fail(400, '序号无效')
    const current = await state(teacher)
    const director = view === 'director'
    if (director && current.game === game && current.human) fail(403, '真人对局只开放共屏')
    const count = current.game === game ? Math.min(12, current[view + 'Seq'] - after) : 0
    const frames = [], paths = new Set()
    if (count > 0) {
      const batch = await Promise.all(Array.from({ length: count }, (_, i) =>
        read('live/frames/' + game + '/' + view + '/' + (after + i + 1) + '.json')))
      for (const raw of batch) {
        if (raw?.game !== game || raw.seq !== after + frames.length + 1) break
        const frame = director ? raw : publicFrame(raw)
        frames.push(frame)
        for (const path of audioPaths(frame, director)) paths.add(path)
      }
    }
    return { state: current, frames, audioUrls: audioUrls(game, paths, director) }
  }

  return async (req, res) => {
    const send = (value, code = 200) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(value))
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Vary', 'Origin')
    try {
      const { method, headers } = req
      const fileOrigin = headers.origin === 'null'
      if (fileOrigin ? env.ALLOW_FILE_ORIGIN === '0' : !allowed(headers.origin, allowedOrigins)) fail(403, '来源未获准')
      if (headers.origin) res.setHeader('Access-Control-Allow-Origin', fileOrigin ? '*' : headers.origin)
      if (method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
        res.setHeader('Access-Control-Max-Age', '600')
        return send(undefined, 204)
      }
      const path = req.url.split('?')[0]
      const params = new URL(req.url, 'http://localhost').searchParams
      const get = method === 'GET'
      if (get && path === '/health') return send({ ok: true, service: 'werewolf-arena-relay', ts: now() })
      if (path === '/teacher/unlock' && method === 'POST') {
        const data = await body(req)
        return send(await unlock(data.code ?? data.passcode, req.socket?.remoteAddress || 'local'))
      }
      const teacher = path.startsWith('/teacher/')
      const expiresAt = teacher && verify(headers.authorization)
      const view = params.get('view') ?? 'public'
      if (!teacher && (view !== 'public' || path.startsWith('/public/command') || method !== 'GET')) fail(403, '仅限老师')
      if (!['director','public'].includes(view)) fail(400, '视角无效')
      if (get && path === '/teacher/session') return send({ unlocked: true, expiresAt })
      if (get && path === '/teacher/memory') return send(await read('private/memory.json') ?? {})
      if (get && path === '/public/assets') return send(await staticAssets())
      if (get && path === '/public/series') return send(await read('catalog/series.json') || [])
      const base = teacher ? '/teacher/' : '/public/'
      if (get && path.startsWith(base + 'series/')) {
        const file = 'series/' + id(path.slice((base + 'series/').length)) + '.json'
        if (teacher) {
          const full = await read('private/' + file)
          if (full) return send(full)
        }
        const detail = await read('catalog/' + file)
        if (!detail) fail(404, '合集不存在')
        return send(publicSeries(detail))
      }
      if (get && path === '/public/replays') return send((await read('catalog/replays.json') || []).map(publicMeta))
      if (get && path === base + 'state') return send(await state(teacher))
      if (get && path === base + 'live/poll') return send(await poll(teacher, view, params))
      if (get && path.startsWith(base + 'replays/')) {
        const game = id(path.slice((base + 'replays/').length))
        const folder = 'replays/' + game + '/'
        const manifest = await read(folder + 'manifest.json')
        if (manifest?.meta?.game !== game || manifest.meta.status !== 'ended') fail(404, '录像不存在')
        const director = view === 'director' && !manifest.meta.hasHuman && !manifest.meta.human
        return send({ meta: director ? manifest.meta : publicMeta(manifest.meta),
          trackUrl: cos.presignGet(prefix + folder + (director ? 'director' : 'public') + '.json'),
          audioUrls: audioUrls(game, manifest.audio, director) })
      }
      if (method === 'POST' && path === '/teacher/command') {
        const data = commandData(await body(req))
        const createdAt = now(), cmdId = createdAt + '-' + randomUUID()
        await cos.putJson(prefix + 'control/commands/' + cmdId + '.json', { ...data, cmdId, createdAt })
        return send({ cmdId, status: 'queued' }, 202)
      }
      if (get && path.startsWith('/teacher/command/')) {
        const cmdId = id(path.slice('/teacher/command/'.length))
        return send(await read('control/acks/' + cmdId + '.json') || { cmdId, status: 'pending' })
      }
      fail(404, '接口不存在')
    } catch (error) {
      if (error.status === 429) res.setHeader('Retry-After', '30')
      if (error instanceof RangeError) return send({ error: '指令参数无效' }, 400)
      send({ error: error.status ? error.message : '中继服务暂时不可用' }, error.status || 502)
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const env = process.env
  const cos = createCosClient({ secretId: env.COS_SECRET_ID, secretKey: env.COS_SECRET_KEY,
    bucket: env.COS_BUCKET, region: env.COS_REGION })
  createServer(createCloudGateway({ cos, teacherTotpSecret: env.TEACHER_TOTP_SECRET, sessionSecret: env.SESSION_SECRET,
    allowedOrigins: origins((env.ALLOWED_ORIGINS || '').split(',').filter(Boolean)) }))
    .listen(Number(env.PORT || 9000), '0.0.0.0')
}
