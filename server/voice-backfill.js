import { randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { VOICES_BY_GENDER, seatGender } from '../web/js/protocol.js'
import { frameVoice, privateNight } from './game-engine.js'
import { createReplayStore, rejectLink, validId } from './recorder.js'
import { createTTSClient, defaultModel, validClock } from './tts-client.js'

const conflict = message => Object.assign(new Error(message), { status: 409 })

// 以导演幕顺序遍历。公开文稿只从公开轨取，导演轨只接收相同的地址和分句。
function plan(meta, recordings) {
  const { game, config } = meta
  const jobs = []
  const mismatch = () => { throw conflict('录像双轨或席位不一致') }
  for (const [index, seat] of config.seats.entries()) {
    if (seat.id !== index + 1 || !VOICES_BY_GENDER[seatGender(seat)].includes(seat.voice)) mismatch()
  }
  for (const [view, frames] of Object.entries(recordings)) {
    if (frames.length !== meta.frames[view] || frames.at(-1)?.phase !== 'end' ||
        frames.at(-1).result !== meta.result) mismatch()
    for (const [i, f] of frames.entries()) {
      if (f.game !== game || f.seq !== i + 1 || f.seat || view === 'public' && f.observer ||
          !isDeepStrictEqual(f.config.seats, config.seats) || f.config.judgeVoice !== config.judgeVoice) mismatch()
      if (f.audio?.startsWith('/voice/' + game + '/d-') || f.phase !== 'end' && f.postgame) mismatch()
    }
  }
  const audience = recordings.public
  let shown = 0, finale, night
  for (const full of recordings.director) {
    if (privateNight(full)) {
      jobs.push({ ...frameVoice(full, full.seq), targets: [full.observer] })
      continue
    }
    // 白天中途接管会只给共屏补发一幕无声的「真人入席」。
    while (audience[shown]?.phase === 'ready' && audience[shown].title === '真人入席') shown++
    const f = audience[shown++]
    if (!f || ['phase','day','speaker','line','result','fx'].some(k => f[k] !== full[k])) mismatch()
    if (f.phase === 'night') {
      if (night === f.day) continue
      night = f.day
    }
    if (f.phase === 'end' && finale) {
      // 发布赛后复盘时重复终局快照，只播报一次判决。
      finale.targets.push(f, full)
      continue
    }
    const cue = frameVoice(f, f.seq)
    if (!cue) continue
    const job = { ...cue, targets: [f, full] }
    jobs.push(job)
    if (f.phase === 'end') finale = job
  }
  if (shown !== audience.length) mismatch()
  const reviews = audience.at(-1).postgame || []
  const fullReviews = recordings.director.at(-1).postgame || []
  if (reviews.length !== fullReviews.length || new Set(reviews.map(r => r.id)).size !== reviews.length) mismatch()
  for (const [index, item] of reviews.entries()) {
    const { id, speech } = item
    const other = fullReviews[index]
    if (!speech || id !== other.id || speech !== other.speech || !config.seats[id - 1]) mismatch()
    jobs.push({ file: 'p-' + id + '.wav', content: { text: speech, voice: config.seats[id - 1].voice },
      targets: [item, other] })
  }
  return jobs
}

// 用磁盘上的单声道 PCM_16 样本数核定时长。只读文件头即可发现截断或错误的分句时钟。
async function clock(path, cues) {
  let wav
  try {
    const stat = await lstat(path)
    if (!stat.isFile()) throw new RangeError('录音文件路径无效')
    if (stat.size <= 44) return
    wav = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    const header = Buffer.alloc(44)
    const { bytesRead } = await wav.read(header)
    const sampleRate = header.readUInt32LE(24)
    const size = header.readUInt32LE(40)
    if (bytesRead !== 44 || header.toString('ascii', 0, 4) !== 'RIFF' || header.readUInt32LE(4) !== stat.size - 8 ||
        header.toString('ascii', 8, 16) !== 'WAVEfmt ' || header.readUInt32LE(16) !== 16 ||
        header.readUInt16LE(20) !== 1 || header.readUInt16LE(22) !== 1 || header.readUInt32LE(28) !== sampleRate * 2 ||
        header.readUInt16LE(32) !== 2 || header.readUInt16LE(34) !== 16 ||
        header.toString('ascii', 36, 40) !== 'data' || size !== stat.size - 44 || size % 2) return
    const duration = size / (2 * sampleRate)
    if (validClock({ cues, sampleRate, duration })) return { duration, sampleRate }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  } finally { await wav?.close() }
}

export async function runVoiceBackfill(gameId, options = {}) {
  const { signal, force = false, onProgress } = options
  const store = options.store || createReplayStore(options.replayRoot)
  if (typeof force !== 'boolean') throw new RangeError('强制重配选项须为布尔值')
  const start = performance.now()
  const initial = await store.voiceMetadata(gameId)
  const release = options.reserved ? null : await store.reserve(gameId)
  let work, client, meta = initial
  const files = new Set()
  const progress = { completed: 0, total: 0, skipped: 0 }
  let seconds = 0, model = initial.voiceModel
  try {
    const recordings = {}
    for (const view of ['director', 'public']) recordings[view] = (await store.loadReplay(gameId, view)).frames
    const jobs = plan(initial, recordings)
    progress.total = jobs.length
    // 强制重配中断时记住已提交的前缀，旧版有效文件不能冒充本次新生成的语音。
    const replacing = force || !!initial.voiceProgress?.force
    const resume = force ? 0 : initial.voiceProgress?.completed || 0
    if (replacing) progress.force = true
    const audioDir = join(store.root, gameId, 'audio')
    await mkdir(audioDir, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error })
    await rejectLink(audioDir)
    const staging = '.voice-' + randomBytes(16).toString('hex')
    work = join(audioDir, staging)
    await mkdir(work, { mode: 0o700 })
    const tts = options.ttsClient || (client = createTTSClient(store.root))
    const patch = voiceStatus => ({ voiceStatus, voiceModel: model, voiceProgress: { ...progress } })
    async function commit(status) {
      if (status === 'ready') delete progress.force
      meta = await store.saveVoice(gameId, recordings, patch(status), work, files)
      files.clear()
    }
    meta = await store.updateVoice(gameId, patch('running'))
    onProgress?.({ ...progress })
    async function align({ file, content, targets }, index) {
      signal?.throwIfAborted()
      const audio = '/voice/' + gameId + '/' + file
      const path = store.resolveAudioPath(gameId, file)
      const cues = targets[0].cues
      const aligned = (!replacing || index < resume) &&
        targets.every(t => t.audio === audio && isDeepStrictEqual(t.cues, cues)) && await clock(path, cues)
      if (aligned) progress.skipped++
      else {
        const outputPath = join(work, file)
        const result = await tts.synthesize({ ...content, gameId, file, staging }, { signal, outputPath })
        signal?.throwIfAborted()
        const info = result?.ok && await clock(outputPath, result.cues)
        if (!info || result.sampleRate !== undefined && result.sampleRate !== info.sampleRate ||
            !Number.isFinite(result.duration) || Math.abs(result.duration - info.duration) > 1 / info.sampleRate) {
          throw new Error('录音或分句时钟无效：' + file)
        }
        model = result.model || process.env.WEREWOLF_TTS_MODEL || defaultModel
        for (const target of targets) Object.assign(target, { audio, cues: result.cues })
        files.add(file)
        seconds += info.duration
      }
      progress.completed++
      onProgress?.({ ...progress, file, reused: !!aligned })
    }
    for (const [index, job] of jobs.entries()) {
      try { await align(job, index) } catch (error) {
        if (files.size) await commit('partial')
        else meta = await store.updateVoice(gameId, patch(progress.completed ? 'partial' : 'failed'))
        throw error
      }
      if (files.size >= 8 && progress.completed < jobs.length) await commit('running')
    }
    await commit('ready')
    const elapsed = (performance.now() - start) / 1000
    return { meta, elapsed, seconds, rtf: seconds ? elapsed / seconds : 0 }
  } catch (error) {
    if (!['partial', 'failed'].includes(meta.voiceStatus)) {
      const completed = meta.voiceProgress?.completed || 0
      await store.updateVoice(gameId, { voiceStatus: completed ? 'partial' : 'failed' })
    }
    throw error
  } finally {
    try {
      await client?.stop()
      if (work) await rm(work, { recursive: true, force: true })
    } finally { await release?.() }
  }
}

async function main() {
  const args = process.argv.slice(2)
  const force = args.at(-1) === '--force'
  if (force) args.pop()
  if (args.length !== 1 || !validId(args[0])) throw new Error('用法：npm run voice:backfill -- <局号> [--force]')
  const controller = new AbortController()
  const stop = () => controller.abort(new Error('已中止配音'))
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  const { meta, elapsed, seconds, rtf } = await runVoiceBackfill(args[0], { force, signal: controller.signal,
    onProgress({ completed, total, file, reused }) {
      if (file) console.log('[' + completed + '/' + total + ']', reused ? '沿用' : '已合成', file)
    } })
  console.log('配音完成', meta.game, '耗时', elapsed.toFixed(2), '秒，新合成', seconds.toFixed(2), '秒，RTF', rtf.toFixed(3))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error('补配失败，' + error.message); process.exitCode = 1 })
}
