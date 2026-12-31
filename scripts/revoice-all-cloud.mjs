import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { cloudEnv, localCos } from './cloud-env.mjs'
import { roster } from '../server/cli/router.js'
import { syncCatalogToCloud, syncSeries } from '../server/cloud-bridge.js'
import { createModelMemory } from '../server/model-memory.js'
import { createReplayStore, publishable, validId } from '../server/recorder.js'
import { createSeriesStore } from '../server/series-store.js'
import { createTTSClient, defaultModel } from '../server/tts-client.js'
import { runVoiceBackfill } from '../server/voice-backfill.js'

const priority = ['12models-grand-brawl-10games', 'gpt9-hy41-evolution-10games', 'gpt9-evolution-10games']

export function parseOptions(args) {
  const { values } = parseArgs({ args, options: {
    'all-publishable': { type: 'boolean' }, 'no-cloud': { type: 'boolean' },
    'force-all': { type: 'boolean' }, 'dry-run': { type: 'boolean' },
    series: { type: 'string', multiple: true }, game: { type: 'string', multiple: true }
  } })
  if (values['all-publishable'] && (values.series || values.game)) {
    throw Error('--all-publishable 不能与 --series 或 --game 同时使用')
  }
  return { series: values.series, games: values.game, noCloud: values['no-cloud'],
    forceAll: values['force-all'], dryRun: values['dry-run'] }
}

export async function planRevoice({ store, seriesStore, series = [], games = [], forceAll = false,
  targetModel = process.env.WEREWOLF_TTS_MODEL || defaultModel }) {
  const all = !series.length && !games.length
  const local = await store.listReplays()
  const rows = local.filter(publishable)
  const available = new Map(rows.map(row => [row.game, row]))
  const order = new Set()
  for (const id of all ? priority : new Set(series)) {
    const schedule = await seriesStore.loadManifest(id)
    if (!schedule && !all) throw Error('未找到系列赛 ' + id)
    for (const game of schedule?.gameIds || []) if (available.has(game)) order.add(game)
  }
  for (const game of games) {
    if (!validId(game) || !local.some(row => row.game === game)) throw Error('未找到录像 ' + game)
    if (available.has(game)) order.add(game)
  }
  if (all) {
    for (const row of rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt))) order.add(row.game)
  }
  return [...order].map(game => {
    const { voiceModel, voiceStatus, voiceProgress } = available.get(game)
    const skip = !forceAll && voiceModel === targetModel && voiceStatus === 'ready'
    const resume = !forceAll && voiceStatus === 'partial' && voiceProgress?.force &&
      (!voiceModel || voiceModel === targetModel)
    return { game, skip, force: !skip && !resume }
  })
}

export async function runRevoiceBatch(options, { createClient = createTTSClient, backfill = runVoiceBackfill,
  sync = syncCatalogToCloud, log = console.log } = {}) {
  const { store, seriesStore, modelMemory, cos, noCloud, dryRun, signal } = options
  const plan = await planRevoice(options)
  const results = [], failures = []
  const jobs = noCloud ? plan.filter(job => !job.skip) : plan
  const label = (i, game) => '[' + (i + 1) + '/' + jobs.length + '] ' + game
  if (dryRun) {
    for (const [i, job] of jobs.entries()) {
      log(label(i, job.game), job.skip ? '仅核对云端' : job.force ? '全量重配' : '断点续接')
    }
    return { jobs, results, failures }
  }
  if (!noCloud && (!cos || !modelMemory)) throw Error('推云需要对象存储和本机记忆')
  const ttsClient = jobs.some(job => !job.skip) ? createClient(store.root) : null
  try {
    for (const [i, { game, skip, force }] of jobs.entries()) {
      signal?.throwIfAborted()
      const row = { game, revoiced: false, elapsed: 0, seconds: 0, rtf: 0, uploaded: 0 }
      results.push(row)
      let action = skip ? '核对云端' : force ? '全量重配' : '断点续接'
      let progress
      try {
        if (!skip) {
          const { elapsed, seconds, rtf, meta } = await backfill(game, { store, ttsClient, force, signal,
            onProgress(update) { progress = update } })
          Object.assign(row, { elapsed, seconds, rtf, revoiced: true })
          if (!publishable(meta)) throw Error('重配后未通过发布检查')
        }
        if (!noCloud) {
          if (!skip) action = '推云'
          const stats = await sync({ cos, replayStore: store, seriesStore, onlyGame: game, forceAudio: !skip })
          if (stats.games === 0) throw Error('没有同步到该局录像')
          row.uploaded = stats.uploaded
        }
      } catch (error) {
        signal?.throwIfAborted()
        const at = progress && !row.revoiced ? '（' + progress.completed + '/' + progress.total + '）' : ''
        row.error = action + '失败' + at + '，' + error.message
        failures.push(row)
      }
      const timing = skip ? '跳过重配' : '重配耗时 ' + row.elapsed.toFixed(2) + ' 秒 / 新合成 ' +
        row.seconds.toFixed(2) + ' 秒 / RTF ' + row.rtf.toFixed(3)
      log(label(i, game), timing + (noCloud ? '' : ' / 云上传 ' + row.uploaded + ' 段') +
        (row.error ? ' / ' + row.error : ''))
    }
  } finally {
    await ttsClient?.stop()
  }

  if (!noCloud) {
    // 仅刷新汇总，避免把本轮失败或未选中的录像再次上传。
    for (const [name, refresh] of [
      ['记忆', () => cos.putJson('arena/private/memory.json', modelMemory.listAllMemory())],
      ['系列赛', () => syncSeries({ cos, seriesStore })]
    ]) {
      try { await refresh() } catch (error) { failures.push({ game: name, error: error.message }) }
    }
  }
  return { jobs, results, failures, skipped: plan.filter(job => job.skip).length }
}

async function main() {
  const options = parseOptions(process.argv.slice(2))
  const env = await cloudEnv()
  const store = createReplayStore(env.WEREWOLF_REPLAY_ROOT)
  const modelMemory = createModelMemory({ memoryRoot: env.WEREWOLF_MEMORY_ROOT })
  const seriesStore = createSeriesStore(store, { modelMemory, roster })
  const cos = options.noCloud || options.dryRun ? null : await localCos(env)
  const controller = new AbortController()
  const stop = () => controller.abort(Error('已中止批量重配'))
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  const { results, failures, skipped } = await runRevoiceBatch({ ...options, store, seriesStore,
    modelMemory, cos, signal: controller.signal })
  if (options.dryRun) return
  const sum = key => results.reduce((total, row) => total + row[key], 0)
  console.table([{ 已重配: results.filter(r => r.revoiced).length,
    跳过重配: skipped, 失败: failures.length, 重配秒数: sum('elapsed').toFixed(2),
    新合成秒数: sum('seconds').toFixed(2), 云上传段数: sum('uploaded') }])
  if (failures.length) {
    console.table(failures.map(row => ({ 局号或汇总: row.game, 失败原因: row.error })))
    process.exitCode = 1
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error('批量重配失败，' + error.message); process.exitCode = 1 })
}
