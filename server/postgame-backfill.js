import { stripVoiceTags, substitutions } from '../web/js/protocol.js'
import { resolveReplayRatings, replayEnd } from '../web/js/scoring.js'
import { executionOf, invoke as invokeCLI, runBatch } from './cli/router.js'
import { parsePayload } from './json.js'
import { cleanRound, createModelMemory } from './model-memory.js'
import { emotions, postgamePrompts, postgameSessionPrompts } from './prompts.js'
import { createReplayStore, recordAudio } from './recorder.js'
import { createTTSClient } from './tts-client.js'

const reviewLine = value => typeof value === 'string' ? value.replace(/(?!\n)[\p{Cc}\p{Cf}]/gu, '').trim() : ''

// 略超长时保留完整句段，找不到断句位置就请该席重新作答。
function lessonText(line) {
  const chars = [...stripVoiceTags(reviewLine(line))]
  if (chars.length <= 60) return chars.join('')
  if (chars.length > 80) return
  const end = chars.slice(0, 60).findLastIndex(c => /[。！？；，,;\n]/.test(c))
  if (end > 0) return chars.slice(0, end + 1).join('').trim().replace(/[，,；;]$/, '。')
}

function reviewText(text) {
  const chars = [...text]
  if (chars.length <= 360) return text
  const start = chars.slice(0, 360)
  const end = start.findLastIndex(c => /[。！？!?；;\n]/.test(c))
  return start.slice(0, end >= 180 ? end + 1 : 360).join('').trim()
}

function readReview(raw) {
  const data = parsePayload(raw)
  if (!data || Object.keys(data).length !== 4 || !emotions.includes(data.voice_emotion) ||
      !Array.isArray(data.lessons) || data.lessons.length < 1 || data.lessons.length > 3) return
  const rawSpeech = reviewLine(data.speech)
  const cleanSpeech = stripVoiceTags(rawSpeech)
  const speech = reviewText(cleanSpeech)
  const reflection = reviewText(stripVoiceTags(reviewLine(data.reflection)))
  if (!speech || !reflection) return
  const lessons = data.lessons.map(lessonText)
  if (lessons.some(line => !line)) return
  // 仅未裁剪的原声稿保留语气标签，反思不参与播报。
  const text = speech === cleanSpeech ? rawSpeech : speech
  return { speech, reflection, lessons: [...new Set(lessons)], text, emotion: data.voice_emotion }
}

const aiSeats = frame => frame.config.seats.filter(seat => seat.id !== frame.human)

async function requestReview(id, request, invoke, signal) {
  for (let attempt = 0; attempt < 3; attempt++) {
    signal?.throwIfAborted()
    const reminder = attempt ? '\n上次未收到有效复盘，请重新提交 speech、reflection、lessons、voice_emotion 四个字段，每条经验控制在60字以内。' : ''
    try {
      // 首次若有本局持久会话则直接续在该席长任务末尾复盘；若重试失败则退回无状态全量复盘兜底。
      const useSession = attempt === 0 && request.session?.sessionId
      const payload = useSession
        ? { ...request, systemPrompt: request.systemPrompt + reminder, signal }
        : { systemPrompt: request.systemPrompt + reminder, userPrompt: request.userPrompt,
          jsonSchema: request.jsonSchema, seatRoute: request.seatRoute, strictModelOnly: request.strictModelOnly,
          effort: request.effort ?? 'high', signal }
      const reply = await invoke(id, payload)
      signal?.throwIfAborted()
      const review = readReview(reply?.data)
      if (review && !(request.strictModelOnly && reply.crossModelSubstituted)) return { ...review, execution: executionOf(reply) }
    } catch {
      signal?.throwIfAborted()
      // 赛后单席重试不占用活局的故障重试门闩。
    }
  }
}

// 只在翻牌后构造全知请求。本人决定不含私记，其他席的决定只按已公开的历史提供。
export async function collectPostgame(frame, decisions, options, seats = aiSeats(frame)) {
  const { invoke = invokeCLI, voice = true, signal, seatSessions, effort = 'high' } = options
  // 本机语音只有一个推理线程。上一条结束再提交，避免排队时间占用下一条的合成超时。
  let recording = Promise.resolve()
  const jobs = seats.map(({ id, model, voice: timbre }) => async () => {
    const own = decisions.filter(item => item.id === id).map(({ day, kind, choice }) => ({ day, kind, choice }))
    const session = seatSessions?.get?.(id)
    const prompt = session?.sessionId
      ? { ...postgameSessionPrompts(frame, id, own, session.cursor), session: { ...session } }
      : postgamePrompts(frame, id, own)
    const request = { ...prompt, effort: effort ?? 'high', seatRoute: model, strictModelOnly: options.strictModelOnly }
    const review = await requestReview(id, request, invoke, signal)
    if (!review) return
    const { speech, reflection, lessons, text, emotion } = review
    const entry = { id, model, role: frame.roles[id], speech, reflection, lessons }
    if (review.execution) entry.execution = review.execution
    if (voice) {
      recording = recording.then(() => {
        if (!signal?.aborted) return recordAudio(entry, { text, voice: timbre, emotion }, frame.game, 'p-' + id + '.wav', options)
      })
    }
    return entry
  })
  let results
  try { results = await runBatch(jobs, 4, signal) }
  finally { await recording }
  signal?.throwIfAborted()
  return results.filter(Boolean).sort((a, b) => a.id - b.id)
}

export function rememberPostgame(memory, frame, entries, date = new Date().toISOString(), meta) {
  if (!memory || !entries.length) return
  const { game, config: { n, wolves, gods, villagers }, day: days, result, roles, recap } = frame
  const board = n + '席 · ' + wolves + '狼' + gods.length + '神' + villagers + '民'
  const { seats } = resolveReplayRatings(frame, meta)
  const eligible = entries.filter(entry => !substitutions(frame, entry.id).length && !entry.execution?.crossModelSubstituted)
  if (!eligible.length) return
  const table = eligible.map(({ id, model, speech, reflection, lessons }) =>
    ({ ...seats[id], model, role: roles[id], speech, reflection, lessons }))
  memory.recordGame(table.map(self => {
    const mirrored = frame.config.seats.filter(seat => seat.model === self.model).length > 1
    const round = cleanRound({ game, ...(mirrored && { seatId: self.id }), date, board, days, result, recap, self,
      tableSummary: table.filter(item => item !== self) })
    return { model: self.model, game, role: self.role, result, date, lessons: round.self.lessons, round }
  }))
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
  let client, release
  try {
    release = await store.reserve?.(gameId)
    const { meta, frames } = await store.loadReplay(gameId)
    const frame = frames.at(-1)
    if (meta.status !== 'ended' || meta.game !== gameId || frame?.phase !== 'end' ||
        frame.game !== gameId || !frame.result || !frame.roles || !frame.finale?.nights) throw conflict('仅能补跑已结束的完整录像')
    const existing = frame.postgame || []
    const present = new Set(existing.map(item => item.id))
    const missing = aiSeats(frame).filter(seat => !present.has(seat.id))
    if (!missing.length) throw conflict('这局已有完整赛后复盘')
    const { frames: director } = await store.loadReplay(gameId, 'director')
    const end = director.at(-1)
    if (end?.phase !== 'end' || end.game !== gameId || end.result !== frame.result) throw conflict('录像双轨终局不一致')
    const decisions = await store.loadDecisions(gameId) ?? recoveredDecisions(director)
    const tts = options.ttsClient || (client = createTTSClient(store.root))
    const resolved = replayEnd(frame, meta)
    const voice = options.voice ?? (meta.voiceMode === undefined || meta.voiceMode === 'realtime')
    const added = await collectPostgame(resolved, decisions, { ...options, voice, strictModelOnly: meta.strictModelOnly || options.strictModelOnly,
      effort: options.effort ?? meta.effectiveEffort ?? 'high', tts, audioPath: store.resolveAudioPath }, missing)
    if (!added.length) throw Object.assign(new Error('本次没有收到有效复盘，请检查模型通道后重试'), { status: 502 })
    const postgame = [...existing, ...added].sort((a, b) => a.id - b.id)
    const updated = await store.savePostgame(gameId, { public: frames, director }, postgame)
    if ((!meta.auditVersion || updated?.audit?.ok) && meta.classification !== 'archived' &&
        meta.memory !== false && options.memory !== false && options.useMemory !== false) {
      try { rememberPostgame(options.modelMemory || createModelMemory(options), resolved, postgame, meta.endedAt, meta) }
      catch {
        const warn = options.onMemoryError || console.warn
        warn('赛后复盘已归档，但经验库写入失败')
      }
    }
    return postgame
  } finally {
    pending.delete(key)
    try { await client?.stop() } finally { await release?.() }
  }
}
