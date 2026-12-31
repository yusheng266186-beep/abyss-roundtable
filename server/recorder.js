import { appendFile, link, lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { basename, join, resolve } from 'node:path'
import { auditMatch } from './match-audit.js'
import { processGone } from './cli/common.js'

const defaultRoot = process.env.WEREWOLF_REPLAY_ROOT || fileURLToPath(new URL('../replays/', import.meta.url))
const tracks = ['director', 'public']
const trackFiles = tracks.flatMap(view => [view + '-frames.json', view + '-frames.ndjson'])
const classifications = ['official', 'archived', 'interrupted']
export const publishable = meta => meta.status === 'ended' && (meta.classification ?? 'official') === 'official' &&
  (!meta.auditVersion || meta.audit?.status === 'accepted')
export const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id)
const readJSON = async path => JSON.parse(await readFile(path, 'utf8'))

export async function atomic(path, data) {
  const tmp = path + '.' + randomUUID() + '.tmp'
  try {
    const content = typeof data === 'string' ? data : Array.isArray(data) ? snapshot(data) : JSON.stringify(data)
    await writeFile(tmp, content, { flag: 'wx', mode: 0o600 })
    await rename(tmp, path)
  } finally {
    await rm(tmp, { force: true })
  }
}

function* snapshot(frames) {
  yield '['
  for (const [i, frame] of frames.entries()) yield (i ? ',' : '') + JSON.stringify(frame)
  yield ']'
}

// 日志中的公开流水与导演心声只追加本幕新条目，读回后恢复为完整快照。
function journal(frame, previous) {
  const item = { ...frame, history: frame.history.slice(previous?.history.length || 0) }
  if (frame.observer) item.observer = { ...frame.observer,
    thoughts: frame.observer.thoughts.slice(previous?.observer.thoughts.length || 0) }
  return JSON.stringify(item) + '\n'
}

async function readTrack(dir, view) {
  const path = join(dir, view + '-frames.json')
  try {
    await rejectLink(path)
    return await readJSON(path)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const log = join(dir, view + '-frames.ndjson')
  await rejectLink(log)
  const lines = (await readFile(log, 'utf8')).split('\n')
  lines.pop() // 意外中断留下的末行没有换行，不属于已提交记录。
  const history = [], thoughts = []
  return lines.map(line => {
    const item = JSON.parse(line)
    history.push(...item.history)
    item.history = [...history]
    if (item.observer) {
      thoughts.push(...item.observer.thoughts)
      item.observer.thoughts = [...thoughts]
    }
    return item
  })
}

export async function rejectLink(path) {
  if ((await lstat(path)).isSymbolicLink()) throw new RangeError('录像路径无效')
}

// 主幕和赛后原声共用同一发布条件，文件、分句和时长必须全部就绪。
export async function recordAudio(target, content, gameId, file, { tts, audioPath, signal }) {
  try {
    const outputPath = audioPath(gameId, file)
    const audio = await tts.synthesize({ ...content, gameId, file }, { signal, outputPath })
    if (!audio.ok) return
    const stat = await lstat(outputPath)
    if (stat.isFile() && stat.size > 44 && Number.isFinite(audio.duration) && audio.cues?.[0]?.[0] === 0 &&
        audio.cues.every(([t, text], i) => Number.isFinite(t) && t < audio.duration &&
          (!i || t > audio.cues[i - 1][0]) && typeof text === 'string' && text.trim())) {
      target.audio = '/voice/' + gameId + '/' + file
      target.cues = audio.cues.map(([t, text]) => [t, text])
      return audio.duration
    }
  } catch { /* 服务降级仍发布完整字幕 */ }
}

function collectAudio(frame, audio) {
  if (frame.audio) audio.add(frame.audio)
  if (frame.phase === 'end') {
    for (const item of frame.postgame || []) if (item.audio) audio.add(item.audio)
  }
}

async function writeTracks(dir, recordings) {
  for (const view of tracks) {
    const frames = recordings[view]
    await atomic(join(dir, view + '-frames.json'), frames)
    await atomic(join(dir, view + '-frames.ndjson'), frames.map((f, i) => journal(f, frames[i - 1])).join(''))
  }
}

// 同卷暂存。所有文件就绪后逐个原子替换，元数据最后提交，写入出错则逆序恢复。
async function publishBatch(work, replacements) {
  const published = []
  try {
    for (const [src, dest] of replacements) {
      const name = basename(dest)
      let backup = join(work, 'old-' + name)
      try {
        if (!(await lstat(dest)).isFile()) throw new RangeError('录像路径无效')
        await link(dest, backup)
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
        backup = null
        await writeFile(join(work, 'new-' + name), '', { flag: 'wx', mode: 0o600 })
      }
      await rename(src, dest)
      published.push({ dest, backup })
    }
  } catch (error) {
    for (const { dest, backup } of published.reverse()) {
      if (backup) await rename(backup, dest)
      else await rm(dest)
    }
    throw error
  }
  for (const { dest, backup } of published) await rm(backup || join(work, 'new-' + basename(dest)))
}

export function createReplayStore(root = defaultRoot) {
  root = resolve(root)
  const commits = new Map()
  function directory(id) {
    if (!validId(id)) throw new RangeError('局号无效')
    return join(root, id)
  }
  function resolveAudioPath(id, file) {
    if (typeof file !== 'string' || !/^(?:p-(?:[1-9]|1[0-2])|d-[1-9]\d*-0|[1-9]\d*-(?:[0-9]|1[0-2]))\.wav$/.test(file)) throw new RangeError('录音文件名无效')
    return join(directory(id), 'audio', file)
  }
  async function audioFile(id, file, liveAudio) {
    const path = resolveAudioPath(id, file)
    await commits.get(id)
    // 只承认已随对应轨道发布的录音，换局后也不能猜文件名取得被撤销的预演。
    const released = liveAudio ? liveAudio.has('/voice/' + id + '/' + file) :
      (await metadata(id)).audioFiles?.includes(file)
    if (!released) throw Object.assign(new Error('录音未发布'), { code: 'ENOENT' })
    await rejectLink(directory(id))
    await rejectLink(join(directory(id), 'audio'))
    await rejectLink(path)
    return path
  }
  async function metadata(id) {
    const dir = directory(id)
    await commits.get(id)
    await rejectLink(dir)
    const path = join(dir, 'meta.json')
    await rejectLink(path)
    const meta = await readJSON(path)
    meta.classification ??= 'official'
    return meta
  }
  // 命令行与服务共用同一局的写锁。只有原进程确已退出才回收，长句合成不设超时。
  async function reserve(id) {
    const dir = directory(id)
    await rejectLink(root)
    await rejectLink(dir)
    const lock = join(dir, '.backfill.lock')
    const busy = () => Object.assign(new Error('录像正在补配或复盘'), { status: 409 })
    const acquire = () => writeFile(lock, String(process.pid), { flag: 'wx', mode: 0o600 })
    try { await acquire() } catch (error) {
      if (error.code !== 'EEXIST') throw error
      await rejectLink(lock)
      const pid = Number(await readFile(lock, 'utf8'))
      if (!processGone(pid)) throw busy()
      const guard = lock + '.reap'
      try { await mkdir(guard) } catch { throw busy() }
      try {
        if (Number(await readFile(lock, 'utf8')) !== pid) throw busy()
        await rm(lock)
        await acquire()
      } finally { await rm(guard, { recursive: true }) }
    }
    const release = () => rm(lock, { force: true })
    try { await recoverVoiceFiles(id) } catch (error) { await release(); throw error }
    return release
  }
  // 进程在批量替换期间意外退出时，暂存的 meta.json 仍在即表示该批没有提交。
  async function recoverVoiceFiles(id) {
    const dir = directory(id)
    const audio = join(dir, 'audio')
    try { await rejectLink(audio) } catch (error) {
      if (error.code === 'ENOENT') return
      throw error
    }
    for (const entry of await readdir(audio, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^\.voice-[0-9a-f]{32}$/.test(entry.name)) continue
      const work = join(audio, entry.name)
      const names = await readdir(work)
      if (names.includes('meta.json')) {
        for (const name of names) {
          const file = name.slice(4)
          if (!/^(old|new)-/.test(name) || file === 'meta.json') continue
          const dest = trackFiles.includes(file) ? join(dir, file) : resolveAudioPath(id, file)
          if (name.startsWith('old-')) {
            const path = join(work, name)
            if (!(await lstat(path)).isFile()) throw new RangeError('录音备份无效')
            await rename(path, dest)
          } else await rm(dest, { force: true })
        }
      }
      await rm(work, { recursive: true })
    }
  }
  async function voiceMetadata(id) {
    const meta = await metadata(id)
    if (meta.game !== id || meta.status !== 'ended') {
      throw Object.assign(new Error('只能补配已完赛的录像'), { status: 409 })
    }
    return meta
  }
  async function updateVoice(id, patch) {
    const meta = { ...await voiceMetadata(id), ...patch, updatedAt: new Date().toISOString() }
    await atomic(join(directory(id), 'meta.json'), meta)
    return meta
  }
  async function saveVoice(id, recordings, patch, work, files) {
    const dir = directory(id)
    const meta = { ...await voiceMetadata(id), ...patch, updatedAt: new Date().toISOString() }
    const shared = new Set()
    for (const frame of recordings.public) collectAudio(frame, shared)
    meta.audioFiles = [...shared].map(url => url.split('/').at(-1))
    if (meta.audioFiles.some(file => file.startsWith('d-'))) throw new RangeError('导演录音越界')
    meta.audioCount = shared.size
    meta.directorAudioCount = new Set(recordings.director.map(f => f.observer?.audio).filter(Boolean)).size
    await rejectLink(join(dir, 'audio'))
    await writeTracks(work, recordings)
    // 用即将发布的双轨和对应的实际文件复读验收，避免沿用配音前的审计结论。
    if (meta.auditVersion) meta.audit = await auditMatch({ ...store,
      loadReplay: async (_, view) => ({ meta, frames: await readTrack(work, view) }),
      audioFile: (game, file, paths) => files.has(file) ? join(work, file) : audioFile(game, file, paths)
    }, id)
    await atomic(join(work, 'meta.json'), meta)
    const batch = [...files].map(file => [join(work, file), resolveAudioPath(id, file)])
    for (const name of [...trackFiles, 'meta.json']) batch.push([join(work, name), join(dir, name)])
    const task = publishBatch(work, batch)
    commits.set(id, task)
    try { await task } finally { commits.delete(id) }
    return meta
  }
  // 新十二席正式完赛必须通过落盘复读才能进入合集和云目录。中途退出可在恢复时补验。
  async function accept(meta) {
    if (meta.status !== 'ended' || !meta.auditVersion) return
    meta.audit = await auditMatch(store, meta.game)
    await atomic(join(directory(meta.game), 'meta.json'), { ...await metadata(meta.game), audit: meta.audit })
  }
  async function listReplays() {
    const entries = await readdir(root, { withFileTypes: true }).catch(error => {
      if (error.code === 'ENOENT') return []
      throw error
    })
    const rows = await Promise.all(entries.filter(e => e.isDirectory() && validId(e.name))
      .map(async entry => {
        try {
          const meta = await metadata(entry.name)
          if (meta?.game === entry.name && typeof meta.createdAt === 'string' && meta.frames && meta.config) return meta
        } catch { /* 单局损坏不影响其他录像 */ }
      }))
    return rows.filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }
  async function loadReplay(id, view = 'public') {
    if (!['director', 'public'].includes(view)) throw new RangeError('录像视角无效')
    let meta = await metadata(id)
    const frames = await readTrack(directory(id), view)
    // 补跑以元数据为双轨提交点。中断留下的单轨更新不对外发布，可再次补跑。
    const end = frames.at(-1)
    if (meta.status === 'ended' && end?.postgame?.length > (meta.postgameCount || 0)) {
      if (meta.postgameCount && !meta.postgameIds) meta = await metadata(id)
      if (!meta.postgameCount) delete end.postgame
      else end.postgame = end.postgame.filter(item => meta.postgameIds.includes(item.id))
    }
    return { meta, frames }
  }
  async function loadDecisions(id) {
    const path = join(directory(id), 'decisions.json')
    await rejectLink(directory(id))
    try {
      await rejectLink(path)
      return await readJSON(path)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
  async function savePostgame(id, recordings, postgame) {
    const dir = directory(id)
    const meta = await metadata(id)
    const count = meta.postgameCount || 0
    const previous = recordings.public.at(-1).postgame || []
    const seats = new Set(postgame.map(item => item.id))
    if (meta.status !== 'ended' || meta.game !== id || previous.length !== count ||
        postgame.length <= count || seats.size !== postgame.length || previous.some(item => !seats.has(item.id))) {
      throw new RangeError('录像已变更')
    }
    // 按座号排序后新席可能插到最前面。先记下旧版录像已发布的席号，不能只按长度截断。
    if (count && !meta.postgameIds) {
      meta.postgameIds = previous.map(item => item.id)
      await atomic(join(dir, 'meta.json'), meta)
    }
    // 旧录像只补齐最后一幕，两轨保留原序号和历史。最后发布元数据及公开录音白名单。
    for (const view of tracks) recordings[view].at(-1).postgame = postgame
    await writeTracks(dir, recordings)
    const audio = new Set()
    for (const frame of recordings.public) collectAudio(frame, audio)
    meta.audioFiles = [...audio].map(url => url.split('/').at(-1))
    meta.audioCount = audio.size
    meta.postgameCount = postgame.length
    meta.postgameIds = [...seats]
    if (meta.voiceMode === 'deferred') meta.voiceStatus = 'pending'
    meta.updatedAt = new Date().toISOString()
    delete meta.audit
    await atomic(join(dir, 'meta.json'), meta)
    await accept(meta)
    return meta
  }
  async function recover() {
    for (const meta of await listReplays()) {
      if (meta.status === 'ended' && ['pending','running'].includes(meta.voiceStatus)) {
        // 另一进程可能正在用命令行配音，只有取得本局写锁才能恢复。
        const release = await reserve(meta.game).catch(error => { if (error.status !== 409) throw error })
        if (!release) continue
        try {
          const current = await voiceMetadata(meta.game)
          if (['pending','running'].includes(current.voiceStatus)) {
            await updateVoice(meta.game, { voiceStatus: current.voiceProgress?.completed ? 'partial' : 'failed' })
          }
        } finally { await release() }
      }
      if (meta.status === 'ended' && meta.auditVersion && !meta.audit) await accept(meta)
      if (meta.status !== 'running') continue
      const dir = directory(meta.game)
      // 赛后生成期间退出也保留已经落盘的判决，允许之后补跑。
      meta.status = meta.endedAt && meta.result ? 'ended' : 'interrupted'
      if (meta.status === 'interrupted' && meta.classification !== 'archived') meta.classification = 'interrupted'
      meta.endedAt ??= new Date().toISOString()
      for (const view of tracks) {
        try {
          const frames = await readTrack(dir, view)
          meta.frames[view] = frames.length
          if (view === 'director') meta.directorAudioCount = new Set(frames.map(f => f.observer?.audio).filter(Boolean)).size
          if (view === 'public') {
            const audio = new Set()
            for (const frame of frames) collectAudio(frame, audio)
            meta.audioFiles = [...audio].map(url => url.split('/').at(-1))
            meta.postgameCount = frames.at(-1)?.postgame?.length || 0
            meta.audioCount = meta.audioFiles.length
          }
        } catch { /* 仍允许删除这局或读取另一轨 */ }
      }
      await atomic(join(dir, 'meta.json'), meta).catch(() => {})
      await accept(meta)
    }
  }
  async function deleteReplay(id) {
    const meta = await metadata(id)
    if (meta.game !== id) throw new RangeError('录像编号不匹配')
    const release = await reserve(id)
    try { await rm(directory(id), { recursive: true }) } finally { await release() }
  }

  async function start({ game, config, human = 0, memory = true, voiceMode, effectiveEffort, persistentSession,
    strictFog, strictModelOnly, classification = 'official' }) {
    if (!classifications.includes(classification)) throw new RangeError('录像分类无效')
    const dir = directory(game)
    await mkdir(root, { recursive: true, mode: 0o700 })
    await rejectLink(root)
    await mkdir(dir, { mode: 0o700 })
    await mkdir(join(dir, 'audio'), { mode: 0o700 })
    const meta = { game, createdAt: new Date().toISOString(), status: 'running', config, classification,
      strictFog, strictModelOnly, voiceMode, directorAudioCount: 0,
      ...(config.n === 12 && !human && classification === 'official' && { auditVersion: 1 }),
      effectiveEffort, persistentSession, human, hasHuman: !!human, frames: { director: 0, public: 0 }, audioCount: 0, postgameCount: 0, memory }
    const frames = { director: [], public: [] }
    const audio = new Set(), directorAudio = new Set()
    const written = { public: 0, director: 0 }
    const log = view => join(dir, view + '-frames.ndjson')
    for (const view of tracks) await writeFile(log(view), '', { flag: 'wx', mode: 0o600 })
    let queue = Promise.resolve(), dirty = true, timer, failure
    // 写盘期间的新帧进入下一批。两个文件都就位后才公布对应计数。
    async function persist() {
      while (dirty) {
        dirty = false
        const snapshot = { ...meta, frames: { ...meta.frames }, updatedAt: new Date().toISOString() }
        if (snapshot.status === 'running') delete snapshot.directorAudioCount
        if (snapshot.status !== 'running') snapshot.audioFiles = [...audio].map(url => url.split('/').at(-1))
        for (const view of tracks) {
          const end = snapshot.frames[view]
          if (end > written[view]) {
            const batch = []
            for (let i = written[view]; i < end; i++) batch.push(journal(frames[view][i], frames[view][i - 1]))
            await appendFile(log(view), batch.join(''))
            written[view] = end
          }
          if (snapshot.status !== 'running') await atomic(join(dir, view + '-frames.json'), frames[view])
        }
        await atomic(join(dir, 'meta.json'), snapshot)
      }
    }
    function flush() {
      clearTimeout(timer)
      timer = null
      queue = queue.catch(() => {}).then(persist).then(() => { failure = undefined }, error => {
        dirty = true
        failure = error
        throw error
      })
      return queue
    }
    function record(view, frame) {
      if (!['director', 'public'].includes(view) || frame.game !== game || frame.seat) throw new Error('录像轨道不匹配')
      frames[view].push(frame)
      meta.frames[view]++
      if (view === 'director' && frame.observer.audio) {
        directorAudio.add(frame.observer.audio)
        meta.directorAudioCount = directorAudio.size
      }
      if (view === 'public') {
        meta.human = frame.human
        meta.hasHuman ||= !!frame.human
        collectAudio(frame, audio)
        meta.audioCount = audio.size
        if (frame.phase === 'end') {
          meta.result = frame.result
          meta.postgameCount = frame.postgame?.length || 0
        }
      }
      dirty = true
      timer ??= setTimeout(() => flush().catch(() => {}), 200)
    }
    function takeover(id) {
      meta.human = id
      meta.hasHuman = dirty = true
      timer ??= setTimeout(() => flush().catch(() => {}), 200)
    }
    async function finish(status = meta.result ? 'ended' : 'stopped') {
      meta.status = status
      if (status === 'ended' && voiceMode === 'deferred') meta.voiceStatus = 'pending'
      if (status !== 'ended' && meta.classification !== 'archived') meta.classification = 'interrupted'
      meta.endedAt ??= new Date().toISOString()
      dirty = true
      await flush()
      await accept(meta)
    }
    await flush()
    async function archiveDecisions(decisions) {
      meta.endedAt = new Date().toISOString()
      dirty = true
      await flush()
      await atomic(join(dir, 'decisions.json'), decisions)
    }
    return { meta, record, takeover, finish, flush, archiveDecisions, audio, directorAudio, get failure() { return failure } }
  }
  const store = { root, recover, start, listReplays, loadReplay, loadDecisions, savePostgame, deleteReplay,
    resolveAudioPath, audioFile, reserve, voiceMetadata, updateVoice, saveVoice }
  return store
}

export const { listReplays, loadReplay, deleteReplay, resolveAudioPath } = createReplayStore()
