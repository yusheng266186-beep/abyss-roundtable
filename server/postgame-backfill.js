import { stripVoiceTags } from '../web/js/protocol.js'
import { invoke as invokeCLI, runBatch } from './cli/router.js'
import { parsePayload } from './json.js'
import { createModelMemory } from './model-memory.js'
import { emotions, postgamePrompts } from './prompts.js'
import { createReplayStore, recordAudio } from './recorder.js'
import { createTTSClient } from './tts-client.js'

function readReview(raw) {
  const data = parsePayload(raw)
  if (!data || Object.keys(data).length !== 3 || typeof data.speech !== 'string' || !data.speech.trim() ||
      !emotions.includes(data.voice_emotion) || !Array.isArray(data.lessons) ||
      data.lessons.length < 1 || data.lessons.length > 3 ||
      data.lessons.some(line => typeof line !== 'string' || !line.trim() || [...line].length > 60)) return
  return { speech: data.speech.trim(), lessons: [...new Set(data.lessons.map(line => line.trim()))],
    emotion: data.voice_emotion }
}

// 只在翻牌后构造全知请求。本人决定不含私记，其他席的决定只按已公开的历史提供。
export async function collectPostgame(frame, decisions, options) {
  const { invoke = invokeCLI, voice = true, signal } = options
  const seats = frame.config.seats.filter(seat => seat.id !== frame.human)
  // 本机语音只有一个推理线程。上一条结束再提交，避免排队时间占用下一条的合成超时。
  let recording = Promise.resolve()
  const jobs = seats.map(({ id, model, voice: timbre }) => async () => {
    try {
      const own = decisions.filter(item => item.id === id).map(({ day, kind, choice }) => ({ day, kind, choice }))
      const request = postgamePrompts(frame, id, own)
      const reply = await invoke(id, { ...request, seatRoute: model, signal })
      signal?.throwIfAborted()
      const review = readReview(reply?.data)
      if (!review) return
      const { speech, lessons, emotion } = review
      const cleanSpeech = stripVoiceTags(speech) || speech
      const cleanLessons = [...new Set(lessons.map(stripVoiceTags).filter(Boolean))]
      const entry = { id, model, role: frame.roles[id], speech: cleanSpeech, lessons: cleanLessons.length ? cleanLessons : lessons }
      if (voice) {
        recording = recording.then(() => {
          if (!signal?.aborted) return recordAudio(entry, { text: speech, voice: timbre, emotion }, frame.game, 'p-' + id + '.wav', options)
        })
      }
      return entry
    } catch {
      signal?.throwIfAborted()
      // 赛后不占用活局的故障重试门闩，单席缺席不影响其余人。
    }
  })
  let results
  try { results = await runBatch(jobs, 4, signal) }
  finally { await recording }
  signal?.throwIfAborted()
  return results.filter(Boolean).sort((a, b) => a.id - b.id)
}

export function rememberPostgame(memory, frame, entries, date) {
  if (!memory || !entries.length) return
  memory.recordGame(entries.map(({ model, role, lessons }) =>
    ({ model, role, lessons, game: frame.game, result: frame.result, date })))
}

// 早期录像没有独立的决定文件，只恢复两轨留下的事实，不推测未公开的暗邀等选择。
function recoveredDecisions(frames) {
  const decisions = []
  for (const frame of frames) {
    const { day, phase, speaker, line, observer, alive } = frame
    const add = (id, kind, choice) => decisions.push({ id, day, kind, choice })
    if (speaker) add(speaker, phase, line)
    if (phase === 'reveal') {
      const ballot = frame.ballots.at(-1)
      for (const { id, target } of ballot.votes) add(id, ballot.kind, target ? '投' + target + '号' : '弃票')
    }
    if (phase === 'run') for (const id of alive) add(id, phase, frame.candidates.includes(id) ? '参选' : '不参选')
    if (phase === 'stay') for (const id of frame.candidates) add(id, phase, frame.stage.includes(id) ? '留选' : '退水')
    if (phase === 'transfer') add(frame.source, phase, line)
    if (phase === 'shot') add(frame.shot[0], phase, line)
    if (phase !== 'night' || !observer?.fx) continue
    if (observer.fx === 'plot') {
      for (const { id, text } of observer.dialogue || []) add(id, 'plot', text)
    } else if (observer.fx === 'knife') {
      for (const [, id, choice] of (observer.detail || '').matchAll(/(\d+)号(弃票|刀\d+号)/g)) add(+id, 'knife', choice)
    } else if (observer.source) {
      const role = observer.identities[observer.source]
      add(observer.source, { 守卫: 'guard', 预言家: 'check', 女巫: 'medicine' }[role], observer.line)
    }
  }
  return decisions
}

const pending = new Set()
const conflict = message => Object.assign(new Error(message), { status: 409 })

export async function runPostgameForReplay(gameId, options = {}) {
  const store = options.store || createReplayStore(options.replayRoot)
  const key = store.root + '/' + gameId
  if (pending.has(key)) throw conflict('这局正在补跑复盘')
  pending.add(key)
  let client
  try {
    const { meta, frames } = await store.loadReplay(gameId)
    const frame = frames.at(-1)
    if (meta.status !== 'ended' || meta.game !== gameId || frame?.phase !== 'end' ||
        frame.game !== gameId || !frame.result || !frame.roles || !frame.finale?.nights) throw conflict('仅能补跑已结束的完整录像')
    if (meta.postgameCount || frame.postgame?.length) throw conflict('这局已有赛后复盘')
    const { frames: director } = await store.loadReplay(gameId, 'director')
    const end = director.at(-1)
    if (end?.phase !== 'end' || end.game !== gameId || end.result !== frame.result) throw conflict('录像双轨终局不一致')
    const decisions = await store.loadDecisions(gameId) ?? recoveredDecisions(director)
    const tts = options.ttsClient || (client = createTTSClient(store.root))
    const postgame = await collectPostgame(frame, decisions, { ...options, tts, audioPath: store.resolveAudioPath })
    if (!postgame.length) throw Object.assign(new Error('本次没有收到有效复盘，请检查模型通道后重试'), { status: 502 })
    await store.savePostgame(gameId, { public: frames, director }, postgame)
    if (meta.memory !== false && options.memory !== false && options.useMemory !== false) {
      try { rememberPostgame(options.modelMemory || createModelMemory(options), frame, postgame, meta.endedAt) }
      catch {
        const warn = options.onMemoryError || console.warn
        warn('赛后复盘已归档，但经验库写入失败')
      }
    }
    return postgame
  } finally {
    pending.delete(key)
    await client?.stop()
  }
}
