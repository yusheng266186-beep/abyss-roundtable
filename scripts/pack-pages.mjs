import { copyFile, mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { root } from './cloud-env.mjs'
import { audioKey, audioPaths, publicFrame, publicMeta } from '../cloud/scf-gateway/contract.js'
import { createReplayStore, validId } from '../server/recorder.js'
import { createSeriesStore } from '../server/series-store.js'
import { createModelMemory } from '../server/model-memory.js'
import { roster } from '../server/cli/router.js'
import { compressedAudio } from '../server/cloud-bridge.js'
import { webResource } from './whiteboard-server.mjs'

const DEFAULT_SERIES = 'gpt9-hy41-evolution-10games'
const DEFAULT_GAMES = [
  'f7a00ff2-4ebe-4560-a445-0f6ba9f3014c', // M7：女巫诈跳预言家三方混战流徽 + 狼王96分翻盘
  'c8cca9a6-881b-43f4-95df-11dd4714fcf8'  // M10：狼队首次触发加时重投 + 同局双96分收官战
]

export async function packPages({
  seriesId = DEFAULT_SERIES,
  gameIds = DEFAULT_GAMES,
  featuredGame = gameIds[0],
  destination = join(root, 'dist/pages'),
  replayStore = createReplayStore(),
  transcode
} = {}) {
  if (seriesId && !validId(seriesId)) throw Error('合集编号无效')
  if (!gameIds.length || !gameIds.every(validId)) throw Error('演示对局编号无效')
  await mkdir(dirname(destination), { recursive: true })
  const dir = await mkdtemp(destination + '-')
  try {
    const web = join(root, 'web')
    for (const entry of await readdir(web, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue
      const file = join(entry.parentPath, entry.name)
      const name = relative(web, file).split(sep).join('/')
      if (!webResource.test(name)) continue
      await mkdir(dirname(join(dir, name)), { recursive: true })
      await copyFile(file, join(dir, name))
    }
    await writeFile(join(dir, '.nojekyll'), '')
    await writeFile(join(dir, 'cloud-config.json'), JSON.stringify({ gatewayUrl: '' }))

    const write = async (key, data) => {
      const target = join(dir, 'offline-media', key)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, data)
    }

    const replays = []
    const directorGames = []
    for (const game of gameIds) {
      const pubRec = await replayStore.loadReplay(game, 'public')
      const dirRec = await replayStore.loadReplay(game, 'director')
      const pubFrames = pubRec.frames.map(publicFrame)
      const meta = publicMeta(pubRec.meta)
      const dirMeta = { ...meta, frames: { public: pubFrames.length, director: dirRec.frames.length } }
      const pubOfflineUrls = {}
      const dirOfflineUrls = {}

      const allAudio = new Set([
        ...pubFrames.flatMap(frame => audioPaths(frame, false)),
        ...dirRec.frames.flatMap(frame => audioPaths(frame, true))
      ])
      for (const path of allAudio) {
        const key = audioKey(game, path, true)
        if (!key) continue
        const { body } = await compressedAudio(replayStore, game, path, transcode)
        await write(key, body)
        const url = './offline-media/' + key
        dirOfflineUrls[path] = url
        if (!key.startsWith('audio-director/')) pubOfflineUrls[path] = url
      }
      replays.push(dirMeta)
      directorGames.push(game)
      await write('replays/' + game + '.json', JSON.stringify({ meta, frames: pubFrames, offlineUrls: pubOfflineUrls }))
      await write('replays/' + game + '-director.json', JSON.stringify({ meta: dirMeta, frames: dirRec.frames, offlineUrls: dirOfflineUrls }))
    }

    const seriesList = []
    if (seriesId) {
      const series = createSeriesStore(replayStore, { modelMemory: createModelMemory(), roster })
      const summary = (await series.listSeries()).find(row => row.id === seriesId)
      if (!summary) throw Error('合集不存在或尚未完赛：' + seriesId)
      const detail = await series.loadSeries(seriesId)
      await write('series/' + seriesId + '.json', JSON.stringify(detail))
      seriesList.push(summary)
    }

    await write('index.json', JSON.stringify({
      demo: true,
      featuredGame,
      featuredTrack: 'director',
      directorGames,
      series: seriesList,
      replays
    }))

    await rm(destination, { recursive: true, force: true })
    await rename(dir, destination)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      series: { type: 'string' },
      games: { type: 'string' },
      out: { type: 'string' }
    }
  })
  const gameIds = values.games ? values.games.split(',').map(s => s.trim()).filter(Boolean) : DEFAULT_GAMES
  await packPages({
    seriesId: values.series ?? DEFAULT_SERIES,
    gameIds,
    destination: values.out ? resolve(values.out) : join(root, 'dist/pages')
  })
  console.log('已生成 GitHub Pages 静态演示站：dist/pages/（内嵌 %d 局全双轨原声实录与系列赛总榜）', gameIds.length)
}
