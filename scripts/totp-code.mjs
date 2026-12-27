import { parseArgs } from 'node:util'
import { currentTotp, totpUri } from '../cloud/totp.js'
import { cloudEnv } from './cloud-env.mjs'

try {
  const { values } = parseArgs({ options: { uri: { type: 'boolean' } } })
  const { TEACHER_TOTP_SECRET: secret } = await cloudEnv()
  if (values.uri) console.log(totpUri(secret))
  else {
    const { code, remainingSec } = currentTotp(secret)
    console.log(`老师动态码 ${code}，云端有效期约剩 ${remainingSec} 秒，同组仅可使用一次。`)
  }
} catch {
  console.error('无法生成动态码，请检查 TEACHER_TOTP_SECRET 和命令参数。')
  process.exitCode = 1
}
