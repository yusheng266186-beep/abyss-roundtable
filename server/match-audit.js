import { lstat } from 'node:fs/promises'
import { isDeepStrictEqual as same } from 'node:util'
import { EFFORTS, ids, visibleSpeech } from '../web/js/protocol.js'
import { executionOf, seatRoutes } from './cli/router.js'

// 两轨独立编号。导演额外收录夜行细节，剩下的每一幕必须逐字段对应公开快照。
function aligned(meta, director, audience) {
  const end = audience.at(-1)
  if (meta.status !== 'ended' || end?.phase !== 'end' || director.at(-1)?.phase !== 'end' ||
      !['好人胜','狼人胜','和局'].includes(end.result) || meta.result !== end.result ||
      meta.frames?.public !== audience.length || meta.frames?.director !== director.length) return false
  let shown = 0
  for (const [index, { observer, seq, ...frame }] of director.entries()) {
    if (seq !== index + 1 || frame.game !== meta.game || !same(observer?.identities, end.roles) ||
        !same(frame.config, meta.config) || frame.seat) return false
    if (frame.phase === 'night' && observer?.fx) continue
    if (frame.phase !== 'end' && (frame.roles || frame.finale || frame.postgame)) return false
    if (!same(audience[shown], { ...frame, seq: shown + 1 })) return false
    shown++
  }
  return shown === audience.length
}

async function checkAudio(store, game, meta, director, audience, checks, issues) {
  const shared = new Set(), privateAudio = new Set()
  const missing = (view, seq) => issues.push({ code: 'MISSING_AUDIO', view, seq })
  for (const f of audience) {
    if (f.audio) shared.add(f.audio)
    else if (f.fx) missing('public', f.seq)
    for (const item of f.postgame || []) {
      if (item.audio === '/voice/' + game + '/p-' + item.id + '.wav') shared.add(item.audio)
      else missing('postgame', item.id)
    }
  }
  for (const { phase, observer, seq } of director) {
    if (phase !== 'night' || !observer?.fx) continue
    if (observer.audio) privateAudio.add(observer.audio)
    else missing('director', seq)
  }
  checks.publicAudio = shared.size
  checks.directorAudio = privateAudio.size
  if (shared.size !== meta.audioCount || meta.directorAudioCount !== undefined && privateAudio.size !== meta.directorAudioCount ||
      !same(new Set(meta.audioFiles), new Set([...shared].map(path => path.split('/').at(-1))))) {
    issues.push({ code: 'AUDIO_COUNT_MISMATCH' })
  }
  const prefix = '/voice/' + game + '/'
  const paths = new Set([...shared, ...privateAudio])
  await Promise.all([...paths].map(async (path, index) => {
    try {
      const file = path.slice(prefix.length)
      if (!path.startsWith(prefix) || file.startsWith('d-') !== privateAudio.has(path) ||
          file.startsWith('d-') && shared.has(path)) throw Error()
      const info = await lstat(await store.audioFile(game, file, paths))
      if (!info.isFile() || info.size <= 44) throw Error()
    } catch {
      const file = typeof path === 'string' && path.startsWith(prefix) && /^[pd\d-]+\.wav$/.test(path.slice(prefix.length))
        ? path.slice(prefix.length) : undefined
      issues.push({ code: 'INVALID_AUDIO', index: index + 1, file })
    }
  }))
  checks.invalidAudio = issues.filter(issue => ['INVALID_AUDIO', 'MISSING_AUDIO'].includes(issue.code)).length
}

const codes = ['OK','EMPTY_PAYLOAD','INVALID_SCHEMA','INVALID_CHOICE','EMPTY_SPEECH','GATE_FALLBACK']
function completeExecution(step, attempt) {
  return step.attempt === attempt && codes.includes(step.validationCode) &&
    ['created','resumed','rebuilt','stateless'].includes(step.sessionMode) &&
    typeof step.resumeRequested === 'boolean' && typeof step.resumeConfirmed === 'boolean' &&
    (step.sessionMode === 'resumed') === step.resumeConfirmed && (!step.resumeConfirmed || step.resumeRequested) &&
    Number.isSafeInteger(step.durationMs) && step.durationMs >= 0 && step.requestedModel &&
    EFFORTS.includes(step.requestedEffort) && (step.reportedEffort === null || EFFORTS.includes(step.reportedEffort)) &&
    (step.reportedModel === null || step.reportedModel === step.actualModel)
}

// 只读十二席正式赛。历史没有写入的标志单独计数，不能由“过”反推兜底。
export async function auditMatch(replayStore, gameId) {
  const issues = [], checks = { tracksConsistent: false, seats: 0, decisions: 0, executions: 0,
    crossModelSubstituted: 0, gateFallback: 0, gateFallbackUnknown: 0, emptySemanticSpeech: 0,
    postgame: 0, postgameRate: 0, publicAudio: 0, directorAudio: 0, invalidAudio: 0 }
  try {
    const [{ meta, frames: audience }, { frames: director }, decisions] = await Promise.all([
      replayStore.loadReplay(gameId, 'public'), replayStore.loadReplay(gameId, 'director'), replayStore.loadDecisions(gameId)
    ])
    const end = audience.at(-1)
    checks.tracksConsistent = meta.game === gameId && aligned(meta, director, audience)
    if (!checks.tracksConsistent) issues.push({ code: 'TRACK_MISMATCH' })
    if ((meta.classification ?? 'official') !== 'official') issues.push({ code: 'NOT_OFFICIAL' })
    const seats = meta.config.seats
    const seen = new Set(), calls = {}
    function verify(id, step) {
      const route = seatRoutes(seats[id - 1]?.model)
      const actual = step?.actualModel
      const branch = step?.fallbackUsed ? route?.backup : route?.primary
      if (!branch || step?.actualProvider !== branch.provider || !actual ||
          actual !== branch.model && actual !== branch.canonicalModel) issues.push({ code: 'ROUTE_MISMATCH', seat: id })
      if (step?.crossModelSubstituted || actual && (actual === branch?.model ? branch.canonicalModel ?? actual : actual) !== route?.primary.model) {
        checks.crossModelSubstituted++
      }
    }
    if (!Array.isArray(decisions) || !decisions.length) issues.push({ code: 'MISSING_DECISIONS' })
    for (const d of decisions || []) {
      const { id, day, kind, choice, executions = [] } = d
      const decision = ++checks.decisions
      if (!executions.length || !choice?.action || !Number.isInteger(id) || id < 1 || id > 12) {
        issues.push({ code: 'INCOMPLETE_DECISION', decision })
      }
      if (executions.length) seen.add(id)
      if (choice?.action === '发言' && !visibleSpeech(choice.text)) {
        checks.emptySemanticSpeech++
        issues.push({ code: 'EMPTY_SPEECH', decision, day, kind, seat: id })
      }
      if (typeof d.gateFallback !== 'boolean') checks.gateFallbackUnknown++
      if (d.gateFallback || executions.some(step => step.validationCode === 'GATE_FALLBACK')) {
        checks.gateFallback++
        issues.push({ code: 'GATE_FALLBACK', decision, seat: id })
      }
      for (const [index, step] of executions.entries()) {
        checks.executions++
        verify(id, step)
        if (meta.auditVersion && !completeExecution(step, index + 1)) {
          issues.push({ code: 'INCOMPLETE_EXECUTION', decision, attempt: index + 1 })
        }
        const seatCalls = calls[id] ??= []
        seatCalls.push({ day, kind, ...executionOf(step) })
      }
    }
    if (meta.auditVersion && checks.gateFallbackUnknown) issues.push({ code: 'MISSING_GATE_FLAGS' })
    if (!same(calls, end?.finale?.executions)) issues.push({ code: 'EXECUTION_MISMATCH' })
    const reviews = end?.postgame ?? []
    for (const id of ids(12)) {
      const seat = seats[id - 1], role = end?.roles?.[id]
      const rating = end?.finale?.ratings?.seats?.[id]
      if (seen.has(id) && seat?.id === id && role && seat.model === rating?.model && role === rating.role) checks.seats++
      const item = reviews.find(r => r.id === id)
      if (!item) continue
      verify(id, item.execution)
      if (item.model === seat?.model && item.role === role && visibleSpeech(item.speech) &&
          visibleSpeech(item.reflection) && Array.isArray(item.lessons) && item.lessons.length &&
          item.lessons.every(visibleSpeech)) checks.postgame++
    }
    if (checks.seats !== 12 || seen.size !== 12 || seats.length !== 12 || meta.config.n !== 12 || meta.hasHuman) {
      issues.push({ code: 'SEAT_MISMATCH' })
    }
    if (checks.crossModelSubstituted) issues.push({ code: 'CROSS_MODEL' })
    checks.postgameRate = checks.postgame / 12
    if (checks.postgame !== 12 || reviews.length !== 12 || meta.postgameCount !== 12) issues.push({ code: 'INCOMPLETE_POSTGAME' })
    await checkAudio(replayStore, gameId, meta, director, audience, checks, issues)
  } catch {
    issues.push({ code: 'UNREADABLE_RECORD' })
  }
  const ok = !issues.length
  return { ok, status: ok ? 'accepted' : 'needs_review', checks, issues }
}
