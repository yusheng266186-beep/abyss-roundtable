import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'

const defaultRoot = fileURLToPath(new URL('../replays/', import.meta.url))
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id)
const readJSON = async path => JSON.parse(await readFile(path, 'utf8'))

async function atomic(path, data) {
  const tmp = path + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(tmp, JSON.stringify(data), { flag: 'wx', mode: 0o600 })
    await rename(tmp, path)
  } finally {
    await rm(tmp, { force: true })
  }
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
    if (typeof file !== 'string' || !/^[1-9]\d*-(?:[1-9]|1[0-2])\.wav$/.test(file)) throw new RangeError('录音文件名无效')
    return join(directory(id), 'audio', file)
  }
  async function audioFile(id, file, liveAudio) {
    const path = resolveAudioPath(id, file)
    // 只承认已随公开幕发布的录音，换局后也不能猜文件名取得被撤销的预演。
    const released = liveAudio ? liveAudio.has('/voice/' + id + '/' + file) :
      (await metadata(id)).audioFiles.includes(file)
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
      .map(e => metadata(e.name).catch(error => {
        if (error.code !== 'ENOENT') throw error
      })))
    return rows.filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }
  async function loadReplay(id, view = 'public') {
    if (!['director', 'public'].includes(view)) throw new RangeError('录像视角无效')
    const meta = await metadata(id)
    const path = join(directory(id), view + '-frames.json')
    await rejectLink(path)
    return { meta, frames: await readJSON(path) }
  }
  async function deleteReplay(id) {
    const meta = await metadata(id)
    if (meta.game !== id) throw new RangeError('录像编号不匹配')
    await rm(directory(id), { recursive: true })
  }

  async function start({ game, config, human = 0 }) {
    const dir = directory(game)
    await mkdir(root, { recursive: true, mode: 0o700 })
    await mkdir(dir, { mode: 0o700 })
    await mkdir(join(dir, 'audio'), { mode: 0o700 })
    const meta = { game, createdAt: new Date().toISOString(), status: 'running', config,
      human, hasHuman: !!human, frames: { director: 0, public: 0 }, audioCount: 0 }
    const frames = { director: [], public: [] }
    const audio = new Set()
    let queue = Promise.resolve(), dirty = true, timer, failure
    // 写盘期间的新帧进入下一批。两个文件都就位后才公布对应计数。
    async function persist() {
      while (dirty) {
        dirty = false
        const snapshot = { ...meta, frames: { ...meta.frames }, updatedAt: new Date().toISOString(),
          audioFiles: [...audio].map(url => url.split('/').at(-1)) }
        const batch = { director: [...frames.director], public: [...frames.public] }
        for (const view of ['director', 'public']) await atomic(join(dir, view + '-frames.json'), batch[view])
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
    function finish(status = meta.result ? 'ended' : 'stopped') {
      meta.status = status
      meta.endedAt = new Date().toISOString()
      dirty = true
      return flush()
    }
    await flush()
    return { meta, record, finish, flush, audio, get failure() { return failure } }
  }
  return { start, listReplays, loadReplay, deleteReplay, resolveAudioPath, audioFile }
}

export const { listReplays, loadReplay, deleteReplay, resolveAudioPath } = createReplayStore()
