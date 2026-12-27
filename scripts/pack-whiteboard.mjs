import { copyFile, mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { cloudEnv, gatewayAddress, root } from './cloud-env.mjs'
import { audioKey, audioPaths, publicFrame, publicMeta } from '../cloud/scf-gateway/contract.js'
import { createReplayStore, validId } from '../server/recorder.js'
import { createSeriesStore } from '../server/series-store.js'
import { roster } from '../server/cli/router.js'
import { compressedAudio } from '../server/cloud-bridge.js'
import { webResource } from './whiteboard-server.mjs'

async function offline(dir, id, store, transcode) {
  const series = createSeriesStore(store, { roster })
  const summary = (await series.listSeries()).find(row => row.id === id)
  if (!summary) throw Error('合集不存在或尚未完赛')
  const write = async (key, data) => {
    const target = join(dir, 'offline-media', key)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, data)
  }
  const rows = []
  for (const game of summary.gameIds) {
    const recording = await store.loadReplay(game, 'public')
    const frames = recording.frames.map(publicFrame)
    const meta = publicMeta(recording.meta)
    const offlineUrls = {}
    for (const path of new Set(frames.flatMap(frame => audioPaths(frame, false)))) {
      const key = audioKey(game, path)
      const { body } = await compressedAudio(store, game, path, transcode)
      await write(key, body)
      offlineUrls[path] = './offline-media/' + key
    }
    rows.push(meta)
    await write('replays/' + game + '.json', JSON.stringify({ meta, frames, offlineUrls }))
  }
  await write('series/' + id + '.json', JSON.stringify(await series.loadSeries(id)))
  await write('index.json', JSON.stringify({ series: [summary], replays: rows }))
}

export async function packWhiteboard({ gatewayUrl, seriesId, destination = join(root,'dist/whiteboard'),
  replayStore = createReplayStore(), transcode } = {}) {
  if (seriesId !== undefined && !validId(seriesId)) throw Error('合集编号无效')
  const config = { gatewayUrl: gatewayUrl ? gatewayAddress(gatewayUrl) : '' }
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
    await copyFile(join(root,'scripts/whiteboard-server.mjs'), join(dir,'serve.mjs'))
    await copyFile(join(root,'scripts/whiteboard-server.ps1'), join(dir,'serve.ps1'))
    await writeFile(join(dir,'cloud-config.json'), JSON.stringify(config))
    await writeFile(join(dir,'启动教室白板.bat'),
      '@echo off\r\nchcp 65001 >nul\r\ncd /d "%~dp0"\r\nwhere node >nul 2>nul\r\nif %errorlevel%==0 (\r\n  node serve.mjs\r\n) else (\r\n  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1"\r\n)\r\nif errorlevel 1 pause\r\n')
    await writeFile(join(dir,'启动教室白板.command'), '#!/bin/sh\ncd "$(dirname "$0")" || exit 1\nexport PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"\nexec node serve.mjs\n', { mode: 0o755 })
    if (seriesId) await offline(dir, seriesId, replayStore, transcode)
    else {
      await mkdir(join(dir, 'offline-media'))
      await writeFile(join(dir, 'offline-media/index.json'), JSON.stringify({ series: [], replays: [] }))
    }
    await rm(destination, { recursive: true, force: true })
    await rename(dir, destination)
  } finally { await rm(dir, { recursive: true, force: true }) }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { 'with-offline-series': { type: 'string' } } })
    const env = await cloudEnv()
    const seriesId = values['with-offline-series']
    await packWhiteboard({ gatewayUrl: env.GATEWAY_URL, seriesId, replayStore: createReplayStore(env.WEREWOLF_REPLAY_ROOT) })
    console.log('已生成 dist/whiteboard/。Windows 双击「启动教室白板.bat」，未安装 Node.js 时自动使用 PowerShell。macOS 安装 Node.js 22 或更高版本后双击「启动教室白板.command」。')
    if (!env.GATEWAY_URL) console.log('未配置网关，可用离线合集或通过 ?cloud= 指定。')
  } catch {
    console.error('打包失败，请检查网关地址、合集编号、本机录音与 ffmpeg。')
    process.exitCode = 1
  }
}
