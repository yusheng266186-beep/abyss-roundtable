import { copyFile, mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { root } from './cloud-env.mjs'
import { audioKey, audioPaths, publicFrame, publicMeta, publicSeries } from '../cloud/scf-gateway/contract.js'
import { createReplayStore, validId } from '../server/recorder.js'
import { createSeriesStore } from '../server/series-store.js'
import { roster } from '../server/cli/router.js'
import { compressedAudio } from '../server/cloud-bridge.js'
import { webResource } from './whiteboard-server.mjs'

const DEFAULT_SERIES = '12models-grand-brawl-10games'
const AUTHORIZED_DIRECTOR_GAMES = Object.freeze([
  '70444b14-bda1-4530-a861-884e63d029ae', // 12席 M10：98分封神收官战（平民力压双预夺徽，神守卫五投五中）
  '9700d18f-8fdf-4e23-bc13-1dee3094eab7', // 12席 M9：2v6史诗翻盘（9人混战夺徽，Kimi狼警长绝地屠民）
  'f7a00ff2-4ebe-4560-a445-0f6ba9f3014c', // 10席 M7：女巫诈跳预言家三方混战流徽 + 狼王96分翻盘
  'c8cca9a6-881b-43f4-95df-11dd4714fcf8'  // 10席 M10：狼队首次触发加时重投 + 同局双96分收官战
])
const DEFAULT_GAMES = [
  '70444b14-bda1-4530-a861-884e63d029ae',
  '9700d18f-8fdf-4e23-bc13-1dee3094eab7'
]

// 仅预先核准的两局精选实录可以随默认包公开导演轨。自定义导出须按局明确授权。
function validateTrack(game, track, recording) {
  const { meta, frames } = recording
  const end = frames.at(-1)
  if (meta.game !== game || meta.status !== 'ended' || end?.phase !== 'end' || !end.result ||
      !end.roles || meta.result !== end.result || meta.frames?.[track] !== frames.length ||
      frames.some(frame => frame.game !== game)) throw Error('不能导出未完赛或不完整的录像')
  if (meta.hasHuman || meta.human || frames.some(frame => frame.human || frame.seat)) {
    throw Error('不能导出真人参与的录像')
  }
}

export async function packPages({
  seriesId = DEFAULT_SERIES,
  gameIds = DEFAULT_GAMES,
  authorizedDirectorGames = AUTHORIZED_DIRECTOR_GAMES,
  featuredGame = gameIds[0],
  destination = join(root, 'dist/pages'),
  replayStore = createReplayStore(),
  transcode
} = {}) {
  if (seriesId && !validId(seriesId)) throw Error('合集编号无效')
  if (!gameIds.length || !gameIds.every(validId)) throw Error('演示对局编号无效')
  if (!gameIds.includes(featuredGame) || !Array.isArray(authorizedDirectorGames) ||
      gameIds.some(game => !authorizedDirectorGames.includes(game))) {
    throw Error('导演轨未获公开授权')
  }
  const series = createSeriesStore(replayStore, { roster })
  let summary
  if (seriesId) {
    summary = (await series.listSeries()).find(row => row.id === seriesId)
    if (!summary || !gameIds.every(game => summary.gameIds.includes(game))) throw Error('对局不在已完赛的指定合集内')
  }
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
      validateTrack(game, 'public', pubRec)
      const dirRec = await replayStore.loadReplay(game, 'director')
      validateTrack(game, 'director', dirRec)
      if (pubRec.meta.result !== dirRec.meta.result) throw Error('双轨终局不一致')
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
        const { body } = await compressedAudio(replayStore, game, path, transcode, join(dir, '.transcode'))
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

    await rm(join(dir, '.transcode'), { recursive: true, force: true })
    const seriesList = []
    if (seriesId) {
      const detail = publicSeries(await series.loadSeries(seriesId))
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
      'authorize-director': { type: 'string' },
      out: { type: 'string' }
    }
  })
  const gameIds = values.games ? values.games.split(',').map(s => s.trim()).filter(Boolean) : DEFAULT_GAMES
  await packPages({
    seriesId: values.series ?? DEFAULT_SERIES,
    authorizedDirectorGames: values['authorize-director']?.split(',').map(s => s.trim()),
    gameIds,
    destination: values.out ? resolve(values.out) : join(root, 'dist/pages')
  })
  console.log('已生成 GitHub Pages 静态演示站：dist/pages/（内嵌 %d 局全双轨原声实录与系列赛总榜）', gameIds.length)
}
