import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'
import { createCosClient } from '../cloud/cos-v5.js'

export const root = fileURLToPath(new URL('../', import.meta.url))
export const envFile = root + '.env.cloud.local'
export const relayName = 'werewolf-arena-relay'

export async function cloudEnv() {
  const text = await readFile(envFile, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error
    return ''
  })
  return { ...parseEnv(text), ...process.env }
}

export function settings(env, dry = false) {
  const appId = env.TENCENT_APP_ID || env.COS_APP_ID || env.COS_BUCKET?.match(/^werewolf-arena-(\d+)$/)?.[1] || (dry ? '0' : '')
  const bucket = env.COS_BUCKET || 'werewolf-arena-' + appId
  const region = env.COS_REGION || env.TENCENT_REGION || 'ap-guangzhou'
  const name = env.SCF_FUNCTION_NAME || env.SCF_FUNCTION || relayName
  if (!/^\d+$/.test(appId) || bucket !== 'werewolf-arena-' + appId ||
      name !== relayName || !/^[a-z]+-[a-z0-9-]+$/.test(region)) throw Error('拒绝操作白名单外的资源')
  const secretId = env.COS_SECRET_ID || env.TENCENT_SECRET_ID || env.TENCENTCLOUD_SECRET_ID
  const secretKey = env.COS_SECRET_KEY || env.TENCENT_SECRET_KEY || env.TENCENTCLOUD_SECRET_KEY
  if (!dry && (!secretId || !secretKey)) throw Error('缺少云端凭据')
  return { bucket, region, secretId, secretKey }
}

export async function localCos(env) {
  const cos = createCosClient(settings(env))
  if (!env.ARENA_DEPLOY_ID || (await cos.getJson('arena/deployment.json'))?.id !== env.ARENA_DEPLOY_ID) {
    throw Error('存储桶归属校验失败')
  }
  return cos
}
export function gatewayAddress(value) {
  const url = new URL(value)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname)) ||
      url.username || url.password || url.search || url.hash || url.pathname !== '/') throw Error('网关地址无效')
  return url.origin
}
