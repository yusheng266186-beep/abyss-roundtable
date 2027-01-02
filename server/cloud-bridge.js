import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, realpath, rename, rm } from 'node:fs/promises'
import { join, basename, dirname, extname } from 'node:path'
import { promisify } from 'node:util'
import { setTimeout as wait } from 'node:timers/promises'
import { createReplayStore, publishable, rejectLink, validId } from './recorder.js'
import { createSeriesStore } from './series-store.js'
import { audioKey, audioPaths, commandData, pick, publicFrame, publicMeta, publicSeries, staticAssetKey } from '../cloud/scf-gateway/contract.js'

const assetTypes = { '.json': 'application/json; charset=utf-8', '.webp': 'image/webp', '.wav': 'audio/wav', '.m4a': 'audio/mp4' }

export async function syncStaticAssetsToCloud({ cos, webRoot, prefix = 'arena/', onProgress }) {
  if (!/^(?:[\w-][\w.-]*\/)*$/.test(prefix)) throw RangeError('静态素材前缀无效')
  if ((await lstat(webRoot)).isSymbolicLink()) throw RangeError('静态素材目录不能是符号链接')
  const root = await realpath(webRoot)
  const paths = []
  async function scan(dir) {
    const parent = join(root, dir)
    if ((await realpath(parent)) !== parent) throw RangeError('静态素材目录越界或包含符号链接')
    for (const entry of await readdir(parent, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) throw RangeError('静态素材不能包含符号链接')
      const path = dir + '/' + entry.name
      if (entry.isDirectory()) await scan(path)
      else if (entry.isFile() && !entry.name.startsWith('.') && staticAssetKey(path)) paths.push(path)
    }
  }
  await scan('assets')
  if (!paths.length) throw Error('未找到静态素材')

  const folder = prefix + 'static-assets/', index = folder + 'index.json'
  const [previous, objects] = await Promise.all([cos.getJson(index), cos.listObjects(folder)])
  const existing = new Set(objects)
  const old = previous?.version === 1 && Array.isArray(previous.files) ? previous.files : []
  const byPath = new Map(old.map(file => [file.path, file]))
  const stats = { uploaded: 0, skipped: 0 }
  const files = []
  for (const path of paths.sort()) {
    const file = join(root, path)
    if ((await realpath(file)) !== file) throw RangeError('静态素材路径越界或包含符号链接')
    const body = await readFile(file)
    const key = staticAssetKey(path), size = body.length
    const sha256 = createHash('sha256').update(body).digest('hex')
    const prior = byPath.get(path)
    if (prior?.key === key && prior.size === size && prior.sha256 === sha256 && existing.has(prefix + key)) {
      stats.skipped++
    } else {
      await cos.putObject(prefix + key, body, { contentType: assetTypes[extname(path)] })
      stats.uploaded++
    }
    files.push({ path, key, size, sha256 })
    onProgress?.({ ...stats, path })
  }
  // 所有对象就绪后才发布索引。仅删除本地素材时也要撤下对应的签名入口。
  if (stats.uploaded || old.length !== files.length) {
    await cos.putJson(index, { version: 1, updatedAt: new Date().toISOString(), files })
  }
  return stats
}

const run = promisify(execFile)
export async function transcodeAudioToM4a(wavPath, m4aPath, { signal, force = false } = {}) {
  signal?.throwIfAborted()
  const source = await lstat(wavPath)
  if (!source.isFile() || !wavPath.endsWith('.wav') || !m4aPath.endsWith('.m4a')) throw Error('转码路径无效')
  if (!force) {
    const cache = await lstat(m4aPath).catch(error => { if (error.code !== 'ENOENT') throw error })
    if (cache?.isFile() && cache.size && cache.mtimeMs >= source.mtimeMs) return m4aPath
  }
  await mkdir(dirname(m4aPath), { recursive: true, mode: 0o700 })
  const tmp = m4aPath + '.' + randomUUID() + '.m4a'
  const encode = codec => run(process.env.FFMPEG_BIN || 'ffmpeg', ['-v','error','-nostdin','-y','-i',wavPath,
    '-vn','-c:a',codec,'-b:a','64k','-ac','1','-movflags','+faststart',tmp],
    { signal, env: { PATH: process.env.PATH, HOME: process.env.HOME } })
  try {
    await encode('aac_at').catch(() => {
      signal?.throwIfAborted()
      return encode('aac')
    })
    signal?.throwIfAborted()
    if (!(await lstat(tmp)).size) throw Error('转码结果为空')
    await rename(tmp, m4aPath)
    return m4aPath
  } finally { await rm(tmp, { force: true }) }
}

export async function compressedAudio(store, game, path, transcode = transcodeAudioToM4a,
  root = join(store.root, '.cloud-cache'), { force = false } = {}) {
  const file = basename(path)
  const wav = await store.audioFile(game, file, new Set([path]))
  const dir = join(root, game)
  for (const folder of [root, dir]) {
    await mkdir(folder, { recursive: true, mode: 0o700 })
    await rejectLink(folder)
  }
  const m4a = join(dir, file.slice(0, -4) + '.m4a')
  await transcode(wav, m4a, { force })
  return { body: await readFile(m4a), bytes: (await lstat(wav)).size }
}

async function uploadAudio({ cos, prefix, replayStore, transcode }, uploaded, game, path, stats, force = false) {
  const key = prefix + audioKey(game, path, true)
  if (force) uploaded.delete(key)
  if (uploaded.has(key)) {
    if (stats) stats.skipped++
    return
  }
  const { body, bytes } = await compressedAudio(replayStore, game, path, transcode, undefined, { force })
  await cos.putObject(key, body, { contentType: 'audio/mp4' })
  uploaded.add(key)
  if (stats) {
    stats.uploaded++
    stats.before += bytes
    stats.after += body.length
  }
}

export async function syncCatalogToCloud({ cos, replayStore = createReplayStore(), seriesStore = createSeriesStore(replayStore),
  prefix = 'arena/', onProgress, transcode, onlyGame, forceAudio = false }) {
  if (onlyGame !== undefined && !validId(onlyGame)) throw RangeError('局号无效')
  const stats = { games: 0, series: 0, uploaded: 0, skipped: 0, before: 0, after: 0 }
  const config = { cos, prefix, replayStore, transcode }
  const uploaded = new Set((await Promise.all(['audio/', 'audio-director/', 'replays/'].map(dir =>
    cos.listObjects(prefix + dir + (onlyGame ? onlyGame + '/' : ''))))).flat())
  const local = await replayStore.listReplays()
  const rows = local.filter(publishable)
  const excluded = new Set(local.filter(row => !publishable(row)).map(row => row.game))
  const catalog = onlyGame ? (await cos.getJson(prefix + 'catalog/replays.json') || [])
    .filter(r => r.game !== onlyGame && !excluded.has(r.game) && r.classification !== 'archived') : []
  for (const row of rows) {
    const game = row.game
    if (onlyGame && game !== onlyGame) continue
    const folder = prefix + 'replays/' + game + '/'
    const summary = publicMeta(row)
    const meta = { ...summary, frames: row.frames }
    // 本地模型路径不进入目录。清单只保留稳定的版本摘要，避免每次同步都误判换版。
    if (!meta.voiceModel && typeof row.voiceModel === 'string' && row.voiceModel) {
      meta.voiceModel = 'local-' + createHash('sha256').update(row.voiceModel).digest('hex')
    }
    const manifest = folder + 'manifest.json'
    const existing = !forceAudio && uploaded.has(manifest) ? await cos.getJson(manifest) : null
    const replace = forceAudio || existing?.meta?.voiceModel !== meta.voiceModel
    if (!replace && existing?.meta?.game === game && existing.meta.updatedAt === row.updatedAt &&
        uploaded.has(folder + 'director.json') && uploaded.has(folder + 'public.json') &&
        existing.audio.every(path => uploaded.has(prefix + audioKey(game, path, true)))) {
      stats.skipped += existing.audio.length
      stats.games++
      catalog.push(summary)
      onProgress?.({ ...stats, game })
      continue
    }
    // 配音进度会留在元数据中，已完整同步的同一版无需重复转码。
    const force = replace || row.voiceStatus === 'ready' && row.voiceProgress?.skipped < row.voiceProgress?.total
    const audio = new Set()
    for (const view of ['public','director']) {
      const recording = await replayStore.loadReplay(game, view)
      const frames = view === 'public' ? recording.frames.map(publicFrame) : recording.frames
      if (frames.at(-1)?.phase !== 'end' || frames.some(f => f.game !== game || f.seat)) throw Error('录像轨道不完整')
      for (const frame of frames) {
        for (const path of audioPaths(frame, view === 'director')) {
          if (audio.has(path)) continue
          audio.add(path)
          await uploadAudio(config, uploaded, game, path, stats, force)
          onProgress?.({ ...stats, game })
        }
      }
      await cos.putJson(folder + view + '.json', frames)
    }
    await cos.putJson(manifest, { meta, audio: [...audio] })
    catalog.push(summary)
    stats.games++
  }
  await cos.putJson(prefix + 'catalog/replays.json', catalog.sort((a,b) => b.createdAt.localeCompare(a.createdAt)))
  stats.series = await syncSeries({ cos, prefix, seriesStore }, catalog)
  return stats
}

export async function syncSeries({ cos, prefix = 'arena/', seriesStore }, catalog) {
  catalog ??= await cos.getJson(prefix + 'catalog/replays.json') || []
  const index = prefix + 'catalog/series.json'
  const previous = await cos.getJson(index) || []
  const games = new Set(catalog.map(row => row.game))
  const list = []
  for (const summary of await seriesStore.listSeries()) {
    if (!summary.gameIds.every(game => games.has(game))) continue
    const detail = await seriesStore.loadSeries(summary.id)
    if (!detail) continue
    await cos.putJson(prefix + 'catalog/series/' + summary.id + '.json', publicSeries(detail))
    await cos.putJson(prefix + 'private/series/' + summary.id + '.json', detail)
    list.push(summary)
  }
  // 缺局后同时撤下两份详情，旧书签也不能继续打开残缺的合集。
  const retained = new Set(list.map(row => row.id))
  for (const { id } of previous) {
    if (!validId(id) || retained.has(id)) continue
    await cos.deleteObject(prefix + 'catalog/series/' + id + '.json')
    await cos.deleteObject(prefix + 'private/series/' + id + '.json')
  }
  await cos.putJson(index, list)
  return list.length
}

function healthSummary({ cli = {}, tts = {} }) {
  const models = Object.entries(cli).map(([name, item]) => [name, {
    ...pick(item, ['executable','authMarker','probe']),
    ...(item.pool && { pool: pick(item.pool, ['script','slots','available','busy']) }) }])
  return { cli: Object.fromEntries(models), tts: pick(tts, ['model','ok','ready','standby','device','queueLength']) }
}

export function createCloudBridge({ app, cos, replayStore = app.store, seriesStore = app.seriesStore,
  prefix = 'arena/', healthCheck = () => app.health(true), transcode, now = Date.now,
  onError = () => console.warn('云端同步遇到错误，请检查连接与转码服务') }) {
  const config = { cos, replayStore, seriesStore, prefix, transcode }
  const uploaded = new Set(), finishing = new Set(), tasks = new Set()
  const pending = { director: new Map(), public: new Map() }
  let live = {}, health, heartbeat, timer, polling, unsubscribe, running = false, lastActive = now()
  let writes = Promise.resolve(), catalog = Promise.resolve()
  function serial(work) {
    const job = writes.then(work)
    writes = job.catch(onError)
    return job
  }
  // 全量同步、单局归档和删除共用目录写队列，避免迟到的上传重新发布已删除的录像。
  function updateCatalog(work) {
    const job = catalog.then(work)
    catalog = job.catch(onError)
    return job
  }
  async function syncMemory() {
    if (app.modelMemory) await cos.putJson(prefix + 'private/memory.json', app.modelMemory.listAllMemory())
  }
  function sync(onlyGame) {
    return updateCatalog(async () => {
      const stats = await syncCatalogToCloud({ ...config, onlyGame })
      await syncMemory()
      return stats
    })
  }
  async function deleteReplay(game) {
    await app.deleteReplay(game)
    const index = prefix + 'catalog/replays.json'
    const rows = (await cos.getJson(index) || []).filter(row => row.game !== game)
    await cos.putJson(index, rows)
    await syncSeries(config, rows)
    for (const dir of ['replays/', 'audio/', 'audio-director/', 'live/frames/']) {
      const keys = await cos.listObjects(prefix + dir + game + '/')
      for (const key of keys) await cos.deleteObject(key)
    }
  }
  function reset(game) {
    uploaded.clear()
    pending.director.clear()
    pending.public.clear()
    live = { game, publicSeq: 0, directorSeq: 0 }
  }
  async function snapshot(online = true) {
    const state = app.state()
    if (state.game !== live.game || live.publicSeq === undefined) reset(state.game)
    // 裁判可能已在下一幕。轮次与阶段只跟随已上传的公开帧，绝不复制本机入口链接。
    const data = { ...pick(state, ['status','pace','blindStart','human','fault','recordingError']),
      ...live, online, heartbeatAt: now(), health }
    if (data.status === 'ended' && finishing.has(data.game)) data.status = 'running'
    await cos.putJson(prefix + 'live/state.json', data)
    return data
  }
  // 短暂断网时保留缺失的帧，下一帧或心跳从断点续传，绝不跨过缺口公布序号。
  async function drain(view) {
    const queue = pending[view], counter = view + 'Seq'
    while (queue.has(live[counter] + 1)) {
      const frame = queue.get(live[counter] + 1)
      const { game, seq } = frame
      if (app.state().game !== game) return
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          for (const path of audioPaths(frame, view === 'director')) await uploadAudio(config, uploaded, game, path)
          await cos.putJson(prefix + 'live/frames/' + game + '/' + view + '/' + seq + '.json', frame)
          break
        } catch (error) {
          if (attempt === 2) throw error
          await wait(300 * (attempt + 1))
        }
      }
      queue.delete(seq)
      live[counter] = seq
      if (view === 'public') Object.assign(live, pick(frame, ['day','phase']))
      await snapshot()
    }
  }
  function publishFrame(view, raw) {
    return serial(async () => {
      if (!['public','director'].includes(view) || !validId(raw.game) || raw.seat ||
          !Number.isSafeInteger(raw.seq) || raw.seq < 1) throw Error('推流轨道无效')
      const current = app.state()
      const { game, seq } = raw
      if (current.game !== game || view === 'director' && current.human) return
      if (live.game !== game) reset(game)
      if (seq <= live[view + 'Seq']) return
      pending[view].set(seq, view === 'public' ? publicFrame(raw) : raw)
      await drain(view)
    })
  }
  async function heartbeatState() {
    await snapshot()
    for (const view of ['public','director']) await drain(view)
  }
  function background(job) {
    tasks.add(job)
    job.then(() => tasks.delete(job), error => {
      tasks.delete(job)
      onError(error)
    })
  }

  async function execute({ cmdId, createdAt, ...command }) {
    const { type, ...data } = commandData(command)
    if (now() - createdAt > 120000) throw Error('指令已超时')
    if (type === 'start') await app.start(data)
    if (type === 'control') await app.control(data)
    if (type === 'probe') health = healthSummary(await healthCheck())
    if (type === 'sync') return sync()
    if (type === 'clearMemory') return updateCatalog(async () => {
      app.modelMemory.clearMemory(data.model || undefined)
      await syncMemory()
      if (seriesStore) await syncSeries(config)
    })
    if (type === 'deleteReplay') return updateCatalog(() => deleteReplay(data.game))
    if (type === 'backfill') {
      const result = await app.backfillReplay(data.game)
      await sync(data.game)
      return pick(result, ['game','postgameCount','warning'])
    }
  }
  const inFlight = new Set(), processed = new Map()
  async function complete(command, key) {
    const { cmdId } = command
    const path = prefix + 'control/acks/' + cmdId + '.json'
    inFlight.add(cmdId)
    try {
      if (!await cos.getJson(path)) {
        let ack = processed.get(cmdId)
        if (!ack) {
          ack = { cmdId, status: 'ok' }
          try { ack.result = await execute(command) }
          catch (error) {
            ack.status = 'error'
            ack.error = error.status === 409 ? '对局状态已变更，请刷新后重试' : '家里主机执行失败，请检查服务或重新发送'
          }
          // 即使状态同步或回执写入失败，本进程下次也只补写，绝不重放命令。
          processed.set(cmdId, ack)
        }
        await serial(() => snapshot())
        await cos.putJson(path, ack)
      }
      await cos.deleteObject(key)
      processed.delete(cmdId)
    } finally {
      inFlight.delete(cmdId)
    }
  }
  async function scan() {
    const dir = prefix + 'control/commands/'
    const keys = (await cos.listObjects(dir)).sort()
    if (keys.length || app.state().status === 'running') lastActive = now()
    for (const key of keys) {
      const command = await cos.getJson(key)
      if (!command || !validId(command.cmdId) || key !== dir + command.cmdId + '.json') continue
      if (inFlight.has(command.cmdId)) continue
      // 体检、补跑和目录写入独立回执，不阻塞随后的暂停、停止等指令。
      if (['sync','probe','backfill','deleteReplay','clearMemory'].includes(command.type)) background(complete(command, key))
      else await complete(command, key)
    }
  }
  function poll() {
    return polling ??= scan().finally(() => { polling = null })
  }
  async function check() {
    try { await poll() } catch (error) { onError(error) }
    if (running) timer = setTimeout(check, now() - lastActive >= 300000 ? 5000 : 1500)
  }
  function beat() {
    if (!running) return
    const delay = app.state().status === 'running' ? 10000 : 20000
    heartbeat = setTimeout(() => serial(heartbeatState).then(beat, beat), delay)
  }
  async function start() {
    if (running) return
    await app.ready
    running = true
    unsubscribe = app.observe?.({
      started(engine) {
        // 云端导演轨也是已获授权的观演流，无须等待本机浏览器订阅。
        if (!engine.hub.human) engine.hub.peek()
        clearTimeout(heartbeat)
        beat()
        serial(() => snapshot())
      },
      frame: publishFrame,
      voiced(game) {
        background(sync(game))
      },
      ended(game) {
        finishing.add(game)
        // 终局帧、赛后原声、录像目录全部提交后，白板才可结束轮询。
        background(serial(heartbeatState).then(() => sync(game)).finally(() => {
          finishing.delete(game)
          return serial(() => snapshot())
        }))
      }
    })
    await Promise.all([serial(() => snapshot()), updateCatalog(syncMemory)])
    if (app.health) background((async () => {
      const status = await app.health(false)
      // 主动探活可能先完成，不让较早的常规检查覆盖它。
      if (health) return
      health = healthSummary(status)
      await serial(() => snapshot())
    })())
    beat()
    check()
  }
  async function flush() {
    await polling
    await Promise.allSettled([...tasks])
    await writes
    await catalog
  }
  async function stop() {
    running = false
    clearTimeout(heartbeat)
    clearTimeout(timer)
    unsubscribe?.()
    await polling?.catch(onError)
    await flush()
    await serial(() => snapshot(false))
  }
  return { publishFrame, poll, start, stop, flush }
}
