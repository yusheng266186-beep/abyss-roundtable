import { mkdir, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { summarizeSeries } from '../web/js/series.js'
import { atomic, rejectLink, validId } from './recorder.js'

function manifest(data, id) {
  const { title, subtitle = '', createdAt, summary = '', highlights = [], gameIds } = data || {}
  if (data?.id !== id || typeof title !== 'string' || !title.trim() || typeof subtitle !== 'string' ||
      typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt)) || typeof summary !== 'string' ||
      !Array.isArray(highlights) || !highlights.every(h => typeof h?.title === 'string' && typeof h.text === 'string') ||
      !Array.isArray(gameIds) || !gameIds.length || !gameIds.every(validId) || new Set(gameIds).size !== gameIds.length) {
    throw new RangeError('合集清单无效')
  }
  return { id, title, subtitle, createdAt, summary, highlights: highlights.map(({ title, text }) => ({ title, text })), gameIds }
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
    await mkdir(dir, { recursive: true, mode: 0o700 })
    await rejectLink(dir)
    await atomic(path, JSON.stringify(entry, null, 2) + '\n')
  }

  async function loadSeries(id) {
    const path = pathFor(id)
    try {
      await rejectLink(dir)
      await rejectLink(path)
      const { gameIds, ...meta } = manifest(JSON.parse(await readFile(path, 'utf8')), id)
      const records = []
      // 逐局释放中间帧。增量日志最后一行不含之前的枪决、对质等公开历史。
      for (const gameId of gameIds) {
        const { meta, frames } = await replayStore.loadReplay(gameId, 'director')
        const endFrame = frames.at(-1)
        if (meta.status !== 'ended' || meta.game !== gameId || endFrame?.phase !== 'end' ||
            endFrame.game !== gameId || !endFrame.roles || !Array.isArray(endFrame.history)) return null
        records.push({ matchNo: records.length + 1, gameId, meta, endFrame })
      }
      return summarizeSeries(meta, records, { memory: modelMemory?.listAllMemory(), efforts })
    } catch (error) {
      // 缺局时隐藏整套合集，避免残缺的榜单和原复盘矛盾。其余单局仍能独立回放。
      if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code) ||
          error instanceof SyntaxError || error instanceof RangeError) return null
      throw error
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
      const { games: gameCount, goodWins, wolfWins, draws, totalAudio } = overview
      const { model, powerScore, rawAvgScore, avgScore, grade } = leaderboard[0]
      const leader = records.find(r => r.kind === 'mvp')
      list.push({ id, title: meta.title, subtitle: meta.subtitle, createdAt: meta.createdAt,
        gameIds: matches.map(m => m.gameId), gameCount, goodWins, wolfWins, draws, totalAudio,
        champion: { model, powerScore, rawAvgScore, avgScore, grade }, mvpLeader: { model: leader.holders[0].model, mvp: leader.value } })
    }
    return list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  }
  return { saveSeries, listSeries, loadSeries }
}
