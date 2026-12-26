// 阶段一启动入口仅检查本机通道并托管语音服务，裁判尚未开局。
import { healthCheck } from './cli/router.js'
import { health } from './tts-client.js'

console.log('命令行通道', await healthCheck())
console.log('语音服务', await health())
