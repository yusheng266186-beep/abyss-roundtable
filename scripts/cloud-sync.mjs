import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { cloudEnv, localCos, root } from './cloud-env.mjs'
import { createReplayStore } from '../server/recorder.js'
import { createModelMemory } from '../server/model-memory.js'
import { createSeriesStore } from '../server/series-store.js'
import { roster } from '../server/cli/router.js'
import { syncCatalogToCloud, syncStaticAssetsToCloud } from '../server/cloud-bridge.js'

async function syncCatalog(env, cos, { game, 'force-audio': forceAudio }) {
  const replayStore = createReplayStore(env.WEREWOLF_REPLAY_ROOT)
  if (game !== undefined && !(await replayStore.listReplays()).some(row => row.game === game)) {
    throw Error('本机找不到指定录像')
  }
  const modelMemory = createModelMemory()
  const seriesStore = createSeriesStore(replayStore, { modelMemory, roster })
  const mb = bytes => (bytes / 1048576).toFixed(2) + ' MB'
  const stats = await syncCatalogToCloud({ cos, replayStore, seriesStore, onlyGame: game, forceAudio,
    onProgress({ uploaded, skipped }) {
      if ((uploaded + skipped) % 20 === 0) console.log('已上传 %d 段，跳过 %d 段', uploaded, skipped)
    } })
  await cos.putJson('arena/private/memory.json', modelMemory.listAllMemory())
  console.log('已同步 %d 局、%d 个合集，上传 %d 段，跳过 %d 段，本次压缩 %s → %s',
    stats.games, stats.series, stats.uploaded, stats.skipped, mb(stats.before), mb(stats.after))
}

try {
  const { values } = parseArgs({ options: {
    'assets-only': { type: 'boolean' }, 'force-audio': { type: 'boolean' }, game: { type: 'string' }
  } })
  if (values['assets-only'] && (values.game !== undefined || values['force-audio'])) {
    throw Error('静态素材同步不能指定录像参数')
  }
  const env = await cloudEnv()
  const cos = await localCos(env)
  if (values['assets-only']) {
    const stats = await syncStaticAssetsToCloud({ cos, webRoot: join(root, 'web') })
    console.log('静态素材同步完成，上传 %d 个，跳过 %d 个。', stats.uploaded, stats.skipped)
  } else await syncCatalog(env, cos, values)
} catch {
  console.error('同步未完成，请检查云配置、静态素材目录或录像目录与本机 ffmpeg。')
  process.exitCode = 1
}
