import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { cloudEnv, localCos } from './cloud-env.mjs'
import { createCloudBridge } from '../server/cloud-bridge.js'
import { createServer } from '../server/index.js'

const env = await cloudEnv()
process.env.WEREWOLF_TTS_TEMPO = env.WEREWOLF_TTS_TEMPO || 'auto'
process.env.WEREWOLF_TTS_DISABLED = env.WEREWOLF_TTS_DISABLED || '0'
// 推流主机固定使用本机语音守护进程。
delete process.env.WEREWOLF_TTS_URL
const server = createServer({ replayRoot: env.WEREWOLF_REPLAY_ROOT })
let bridge, closing
async function shutdown() {
  if (closing) return
  closing = true
  try {
    await server.shutdown()
    await bridge?.stop()
  } catch { process.exitCode = 1 }
}
try {
  if (env.CLOUD_BRIDGE !== '0') bridge = createCloudBridge({ app: server.app, cos: await localCos(env) })
  await server.app.ready
  server.listen(Number(env.PORT || 3900), '127.0.0.1')
  await once(server, 'listening')
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
  await bridge?.start()
  const port = server.address().port
  console.log('本机导演台端口 %d，云中继%s', port, bridge ? '已开启' : '已关闭')
  if (env.CLOUD_OPEN_BROWSER !== '0') {
    const child = spawn('open', [server.app.login(port)], { stdio: 'ignore', env: { PATH: process.env.PATH, HOME: process.env.HOME } })
    child.on('error', () => console.error('无法打开本机导演台。'))
  }
  if (process.env.WEREWOLF_TTS_DISABLED !== '1') server.app.warmup().catch(() => {})
} catch {
  console.error('启动失败，请检查端口与云端配置。')
  process.exitCode = 1
  await shutdown()
}
