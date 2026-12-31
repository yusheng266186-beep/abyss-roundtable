import { mkdir, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { EFFORTS } from '../web/js/protocol.js'
import { summarizeSeries } from '../web/js/series.js'
import { atomic, publishable, rejectLink, validId } from './recorder.js'

function unavailable(error) {
  if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code) ||
      error instanceof SyntaxError || error instanceof RangeError) return null
  throw error
}

function manifest(data, id) {
  const { title, subtitle = '', createdAt, summary = '', highlights = [], gameIds, efforts, effectiveEffort, ratingVersion } = data || {}
  if (data?.id !== id || typeof title !== 'string' || !title.trim() || typeof subtitle !== 'string' ||
      typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt)) || typeof summary !== 'string' ||
      !Array.isArray(highlights) || !highlights.every(h => typeof h?.title === 'string' && typeof h.text === 'string' &&
        (h.stars === undefined || Number.isInteger(h.stars) && h.stars >= 1 && h.stars <= 5)) ||
      !Array.isArray(gameIds) || !gameIds.length || !gameIds.every(validId) || new Set(gameIds).size !== gameIds.length ||
      (ratingVersion !== undefined && (!Number.isInteger(ratingVersion) || ratingVersion < 2 || ratingVersion > 5)) ||
      (effectiveEffort !== undefined && (!effectiveEffort || typeof effectiveEffort !== 'object' ||
        Array.isArray(effectiveEffort) || Object.entries(effectiveEffort).some(([game, level]) =>
          !gameIds.includes(game) || !EFFORTS.includes(level)))) ||
      (efforts !== undefined && (!efforts || typeof efforts !== 'object' || Array.isArray(efforts)))) {
    throw new RangeError('合集清单无效')
  }
  return { id, title, subtitle, createdAt, summary,
    ...(ratingVersion !== undefined && { ratingVersion }),
    highlights: highlights.map(({ title, text, stars }) => ({ title, text, ...(stars !== undefined && { stars }) })), gameIds,
    ...(effectiveEffort && { effectiveEffort }),
    ...(efforts ? { efforts: { ...efforts } } : null) }
}

export function createSeriesStore(replayStore, { modelMemory, roster = {} } = {}) {
  const dir = join(replayStore.root, 'series')
  const routes = { ...roster.extraModels, ...Object.fromEntries((roster.seats || []).map(s => [s.model, s])) }
  const efforts = Object.fromEntries(Object.entries(routes).map(([model, route]) =>
    [model, route.primary?.effort ?? route.effort ?? roster.effort]))

  function pathFor(id) {
    if (!validId(id)) throw new RangeError('合集编号无效')
    return join(dir, id + '.json')
  }

  // 仅供本机归档脚本写清单，接口只读。评分、经验和录像内容不落入清单。
  async function saveSeries(data) {
    const path = pathFor(data.id)
    const entry = manifest(data, data.id)
    const levels = { ...entry.effectiveEffort }
    for (const replay of await replayStore.listReplays()) {
      if (entry.gameIds.includes(replay.game) && replay.effectiveEffort) levels[replay.game] = replay.effectiveEffort
    }
    if (Object.keys(levels).length) entry.effectiveEffort = levels
    await mkdir(dir, { recursive: true, mode: 0o700 })
    await rejectLink(dir)
    await atomic(path, JSON.stringify(entry, null, 2) + '\n')
  }

  // 调度只读赛程。即使部分场次无法发布，其余场次仍可按清单顺序处理。
  async function loadManifest(id) {
    const path = pathFor(id)
    try {
      await rejectLink(dir)
      await rejectLink(path)
      return manifest(JSON.parse(await readFile(path, 'utf8')), id)
    } catch (error) { return unavailable(error) }
  }

  async function loadSeries(id) {
    const schedule = await loadManifest(id)
    if (!schedule) return null
    try {
      const { gameIds, efforts: manifestEfforts, ...meta } = schedule
      const records = []
      // 逐局释放中间帧。增量日志最后一行不含之前的枪决、对质等公开历史。
      for (const gameId of gameIds) {
        const { meta, frames } = await replayStore.loadReplay(gameId, 'director')
        const endFrame = frames.at(-1)
        if (!publishable(meta) || meta.game !== gameId || endFrame?.phase !== 'end' ||
            endFrame.game !== gameId || !endFrame.roles || !Array.isArray(endFrame.history)) return null
        // 历史元数据没有导演原声计数，直接从这次已读取的导演帧去重，不回写录像。
        const directorAudioCount = meta.directorAudioCount ?? new Set(frames.map(f => f.observer?.audio).filter(Boolean)).size
        records.push({ matchNo: records.length + 1, gameId, meta: { ...meta, directorAudioCount }, endFrame })
      }
      return summarizeSeries(meta, records, { memory: modelMemory?.listAllMemory(),
        efforts: manifestEfforts ? { ...efforts, ...manifestEfforts } : efforts })
    } catch (error) {
      // 缺局时隐藏整套合集，避免残缺的榜单和原复盘矛盾。其余单局仍能独立回放。
      return unavailable(error)
    }
  }

  async function listSeries() {
    let files
    try {
      await rejectLink(dir)
      files = await readdir(dir, { withFileTypes: true })
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR' || error instanceof RangeError) return []
      throw error
    }
    const list = []
    for (const file of files) {
      if (!file.isFile() || !file.name.endsWith('.json')) continue
      const id = file.name.slice(0, -5)
      if (!validId(id)) continue
      const detail = await loadSeries(id)
      if (!detail) continue
      const { meta, overview, matches, leaderboard, records } = detail
      const { games: gameCount, goodWins, wolfWins, draws, totalAudio, totalDirectorAudio } = overview
      if (!leaderboard.length) continue
      const { model, powerScore, rawAvgScore, avgScore, grade } = leaderboard[0]
      const leader = records.find(r => r.kind === 'mvp')
      list.push({ id, title: meta.title, subtitle: meta.subtitle, createdAt: meta.createdAt,
        gameIds: matches.map(m => m.gameId), gameCount, goodWins, wolfWins, draws, totalAudio, totalDirectorAudio,
        champion: { model, powerScore, rawAvgScore, avgScore, grade }, mvpLeader: leader ? { model: leader.holders[0].model, mvp: leader.value } : null })
    }
    return list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  }
  return { saveSeries, listSeries, loadSeries, loadManifest }
}
