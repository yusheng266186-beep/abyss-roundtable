import { cloudEnv, localCos } from './cloud-env.mjs'
import { createReplayStore } from '../server/recorder.js'
import { createSeriesStore } from '../server/series-store.js'
import { roster } from '../server/cli/router.js'
import { syncCatalogToCloud } from '../server/cloud-bridge.js'

try {
  const env = await cloudEnv()
  const replayStore = createReplayStore(env.WEREWOLF_REPLAY_ROOT)
  const seriesStore = createSeriesStore(replayStore, { roster })
  const mb = bytes => (bytes / 1048576).toFixed(2) + ' MB'
  const stats = await syncCatalogToCloud({ cos: await localCos(env), replayStore, seriesStore,
    onProgress({ uploaded, skipped }) {
      if ((uploaded + skipped) % 20 === 0) console.log('已上传 %d 段，跳过 %d 段', uploaded, skipped)
    } })
  console.log('已同步 %d 局、%d 个合集，上传 %d 段，跳过 %d 段，本次压缩 %s → %s',
    stats.games, stats.series, stats.uploaded, stats.skipped, mb(stats.before), mb(stats.after))
} catch {
  console.error('同步未完成，请检查云配置、录像目录和本机 ffmpeg。')
  process.exitCode = 1
}
