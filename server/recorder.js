import { appendFile, lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'

const defaultRoot = process.env.WEREWOLF_REPLAY_ROOT || fileURLToPath(new URL('../replays/', import.meta.url))
const tracks = ['director', 'public']
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id)
const readJSON = async path => JSON.parse(await readFile(path, 'utf8'))

async function atomic(path, data) {
  const tmp = path + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(tmp, Array.isArray(data) ? snapshot(data) : JSON.stringify(data), { flag: 'wx', mode: 0o600 })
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

async function rejectLink(path) {
  if ((await lstat(path)).isSymbolicLink()) throw new RangeError('录像路径无效')
}

export function createReplayStore(root = defaultRoot) {
  root = resolve(root)
  function directory(id) {
    if (!validId(id)) throw new RangeError('局号无效')
    return join(root, id)
  }
  function resolveAudioPath(id, file) {
    if (typeof file !== 'string' || !/^(?:d-[1-9]\d*-0|[1-9]\d*-(?:[0-9]|1[0-2]))\.wav$/.test(file)) throw new RangeError('录音文件名无效')
    return join(directory(id), 'audio', file)
  }
  async function audioFile(id, file, liveAudio) {
    const path = resolveAudioPath(id, file)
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
    await rejectLink(dir)
    const path = join(dir, 'meta.json')
    await rejectLink(path)
    return readJSON(path)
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
    const meta = await metadata(id)
    return { meta, frames: await readTrack(directory(id), view) }
  }
  async function recover() {
    for (const meta of await listReplays()) {
      if (meta.status !== 'running') continue
      const dir = directory(meta.game)
      meta.status = 'interrupted'
      meta.endedAt = new Date().toISOString()
      for (const view of tracks) {
        try {
          const frames = await readTrack(dir, view)
          meta.frames[view] = frames.length
          if (view === 'public') {
            meta.audioFiles = frames.filter(f => f.audio).map(f => f.audio.split('/').at(-1))
            meta.audioCount = meta.audioFiles.length
          }
        } catch { /* 仍允许删除这局或读取另一轨 */ }
      }
      await atomic(join(dir, 'meta.json'), meta).catch(() => {})
    }
  }
  async function deleteReplay(id) {
    const meta = await metadata(id)
    if (meta.game !== id) throw new RangeError('录像编号不匹配')
    await rm(directory(id), { recursive: true })
  }

  async function start({ game, config, human = 0 }) {
    const dir = directory(game)
    await mkdir(root, { recursive: true, mode: 0o700 })
    await rejectLink(root)
    await mkdir(dir, { mode: 0o700 })
    await mkdir(join(dir, 'audio'), { mode: 0o700 })
    const meta = { game, createdAt: new Date().toISOString(), status: 'running', config,
      human, hasHuman: !!human, frames: { director: 0, public: 0 }, audioCount: 0 }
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
      if (view === 'director' && frame.observer.audio) directorAudio.add(frame.observer.audio)
      if (view === 'public') {
        meta.human = frame.human
        meta.hasHuman = !!frame.human
        if (frame.audio) audio.add(frame.audio)
        meta.audioCount = audio.size
        if (frame.phase === 'end') meta.result = frame.result
      }
      dirty = true
      timer ??= setTimeout(() => flush().catch(() => {}), 200)
    }
    function takeover(id) {
      meta.human = id
      meta.hasHuman = dirty = true
      timer ??= setTimeout(() => flush().catch(() => {}), 200)
    }
    function finish(status = meta.result ? 'ended' : 'stopped') {
      meta.status = status
      meta.endedAt = new Date().toISOString()
      dirty = true
      return flush()
    }
    await flush()
    return { meta, record, takeover, finish, flush, audio, directorAudio, get failure() { return failure } }
  }
  return { root, recover, start, listReplays, loadReplay, deleteReplay, resolveAudioPath, audioFile }
}

export const { listReplays, loadReplay, deleteReplay, resolveAudioPath } = createReplayStore()
