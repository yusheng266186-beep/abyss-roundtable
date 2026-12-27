import { createHash, createHmac, randomUUID } from 'node:crypto'
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { cloudEnv, envFile, root, relayName, settings, gatewayAddress } from './cloud-env.mjs'
import { createCosClient } from '../cloud/cos-v5.js'
import { base32Decode } from '../cloud/totp.js'
import { origins } from '../cloud/scf-gateway/contract.js'

const sha = data => createHash('sha256').update(data).digest('hex')
const hmac = (key, data) => createHmac('sha256', key).update(data).digest()
const host = 'scf.tencentcloudapi.com'

export function tc3({ secretId, secretKey, region }, action, body, timestamp = Math.floor(Date.now()/1000)) {
  const date = new Date(timestamp * 1000).toISOString().slice(0,10)
  const content = 'application/json; charset=utf-8'
  const signed = 'content-type;host;x-tc-action'
  const canonical = 'POST\n/\n\ncontent-type:' + content + '\nhost:' + host +
    '\nx-tc-action:' + action.toLowerCase() + '\n\n' + signed + '\n' + sha(body)
  const scope = date + '/scf/tc3_request'
  const key = hmac(hmac(hmac('TC3' + secretKey, date), 'scf'), 'tc3_request')
  const signature = hmac(key, ['TC3-HMAC-SHA256', timestamp, scope, sha(canonical)].join('\n')).toString('hex')
  return { 'Content-Type': content, 'X-TC-Action': action, 'X-TC-Version': '2018-04-16',
    'X-TC-Timestamp': String(timestamp), 'X-TC-Region': region,
    Authorization: 'TC3-HMAC-SHA256 Credential=' + secretId + '/' + scope +
      ', SignedHeaders=' + signed + ', Signature=' + signature }
}

export async function gatewayZip() {
  const dir = await mkdtemp(join(tmpdir(), 'arena-scf-'))
  try {
    for (const file of ['cloud/scf-gateway/index.js', 'cloud/scf-gateway/contract.js', 'cloud/scf-gateway/package.json',
      'cloud/cos-v5.js', 'cloud/totp.js', 'web/js/protocol.js']) {
      await mkdir(join(dir, dirname(file)), { recursive: true })
      await copyFile(join(root, file), join(dir, file))
    }
    await copyFile(join(dir, 'cloud/scf-gateway/package.json'), join(dir, 'package.json'))
    const bootstrap = await readFile(join(root, 'cloud/scf-gateway/scf_bootstrap'), 'utf8')
    await writeFile(join(dir, 'scf_bootstrap'), bootstrap.replaceAll('\r',''))
    await chmod(join(dir, 'scf_bootstrap'), 0o755)
    execFileSync('zip', ['-q','-X','-r','relay.zip','scf_bootstrap','package.json','cloud','web'], { cwd: dir,
      env: { PATH: process.env.PATH, COPYFILE_DISABLE: '1' } })
    return await readFile(join(dir,'relay.zip'))
  } finally { await rm(dir, { recursive: true, force: true }) }
}

function cors(extra) {
  const sites = origins(extra)
  if (sites.some(origin => !/^https?:\/\/[\w.-]+(?::(?:\d{1,5}|\*))?$/.test(origin))) throw Error('来源无效')
  // 本地文件没有可列举的站点。跨域读取仍须通过私有桶的对象签名校验。
  const rules = [...sites, '*'].map(origin => {
    // COS 根据读方法自动响应预检，OPTIONS 不能列入 AllowedMethod 枚举。
    return '<CORSRule><AllowedOrigin>' + origin + '</AllowedOrigin><AllowedMethod>GET</AllowedMethod>' +
      '<AllowedMethod>HEAD</AllowedMethod><AllowedHeader>Range</AllowedHeader><MaxAgeSeconds>600</MaxAgeSeconds></CORSRule>'
  })
  return '<CORSConfiguration>' + rules.join('') + '</CORSConfiguration>'
}

async function save(key, value) {
  const old = await readFile(envFile, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error
    return ''
  })
  const lines = old.split(/\r?\n/).filter(line => !new RegExp('^\\s*(?:export\\s+)?' + key + '\\s*=').test(line))
  await writeFile(envFile, [...lines, key + '=' + value, ''].join('\n'), { mode: 0o600 })
  await chmod(envFile, 0o600)
}

export async function deploy(env, dry = false, request = fetch, persist = save) {
  const config = settings(env, dry)
  const extra = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)
  const xml = cors(extra)
  const ZipFile = (await gatewayZip()).toString('base64')
  const runtime = { Runtime: 'Nodejs20.19', Type: 'HTTP' }
  if (dry) return { name: relayName, ...runtime, zipBytes: Buffer.byteLength(ZipFile,'base64') }
  if (!env.TEACHER_TOTP_SECRET || !env.SESSION_SECRET) throw Error('未配置老师动态码密钥或签发密钥')
  base32Decode(env.TEACHER_TOTP_SECRET)
  const cos = createCosClient({ ...config, fetch: request })
  const control = { region: config.region, secretId: env.TENCENT_SECRET_ID || config.secretId,
    secretKey: env.TENCENT_SECRET_KEY || config.secretKey }
  async function call(action, params = {}) {
    const body = JSON.stringify({ ...params, FunctionName: relayName, Namespace: 'default' })
    const response = await request('https://' + host, { method: 'POST', body, headers: tc3(control, action, body),
      signal: AbortSignal.timeout(30000), redirect: 'error' })
    const { Response: result } = await response.json()
    if (result?.Error) throw Object.assign(Error('云函数请求失败'), { code: result.Error.Code })
    if (!response.ok || !result) throw Error('云函数响应无效')
    return result
  }
  // 先核实两个目标的归属，再执行任何写操作。已有同名资源不能靠名字认领。
  const previous = await call('GetFunction', { ShowCode: 'FALSE' }).catch(error => {
    if (!['ResourceNotFound.Function','ResourceNotFound.FunctionName'].includes(error.code)) throw error
  })
  const exists = await cos.headObject('')
  const owner = env.ARENA_DEPLOY_ID
  const marker = 'arena/deployment.json'
  if (previous && (!owner || previous.Description !== relayName + '/' + owner ||
      previous.Type !== runtime.Type || previous.Runtime !== runtime.Runtime)) throw Error('同名函数不属于本部署')
  if (exists && (!owner || (await cos.getJson(marker))?.id !== owner)) throw Error('同名存储桶不属于本部署')
  const id = owner || randomUUID()
  if (!owner) await persist('ARENA_DEPLOY_ID', id)
  if (!exists) {
    await cos.createBucket()
    await cos.putJson(marker, { id })
  }
  await cos.setCors(xml)
  const variables = { COS_BUCKET: config.bucket, COS_REGION: config.region, COS_SECRET_ID: config.secretId,
    COS_SECRET_KEY: config.secretKey, TEACHER_TOTP_SECRET: env.TEACHER_TOTP_SECRET, SESSION_SECRET: env.SESSION_SECRET,
    ALLOWED_ORIGINS: extra.join(','), ALLOW_FILE_ORIGIN: env.ALLOW_FILE_ORIGIN === '0' ? '0' : '1' }
  const options = { MemorySize: 128, Timeout: 30, Description: relayName + '/' + id,
    Environment: { Variables: Object.entries(variables).map(([Key, Value]) => ({ Key, Value })) } }
  async function ready() {
    for (let i = 0; i < 45; i++) {
      const { Status } = await call('GetFunction', { ShowCode: 'FALSE' })
      if (Status === 'Active') return
      if (/Failed/.test(Status)) break
      await wait(2000)
    }
    throw Error('函数尚未就绪')
  }
  if (previous) {
    await call('UpdateFunctionConfiguration', options)
    await ready()
    await call('UpdateFunctionCode', { ZipFile })
  } else await call('CreateFunction', { ...options, ...runtime, Code: { ZipFile } })
  await ready()
  const TriggerName = 'arena_url'
  // 平台可以自行生成触发器名。按当前函数版本取唯一的 HTTP 入口。
  const lookup = async () => (await call('ListTriggers')).Triggers.find(item =>
    item.Type === 'http' && (!item.Qualifier || item.Qualifier === '$LATEST'))
  let trigger = await lookup()
  if (!trigger) {
    const TriggerDesc = JSON.stringify({ AuthType: 'NONE', NetConfig: { EnableExtranet: true, EnableIntranet: false } })
    await call('CreateTrigger', { Type: 'http', Qualifier: '$LATEST', TriggerName, TriggerDesc, Enable: 'OPEN' })
  }
  for (let i = 0; i < 10; i++) {
    trigger ||= await lookup()
    const desc = JSON.parse(trigger?.TriggerDesc || '{}')
    const address = desc.NetConfig?.ExtranetUrl
    if (address && desc.AuthType === 'NONE') {
      const url = gatewayAddress(address)
      if (!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.tencentscf\.com$/.test(url)) throw Error('云函数网关地址无效')
      await persist('GATEWAY_URL', url)
      return { url }
    }
    trigger = null
    await wait(1500)
  }
  throw Error('未获得函数公网地址')
}

function deploymentSummary(error) {
  // 仅显示已知错误类别、状态码或本地中文摘要，不输出请求或云端消息。
  const category = String(error.code).split('.')[0]
  if (['AuthFailure','UnauthorizedOperation','InvalidParameter','InvalidParameterValue','ResourceNotFound',
    'ResourceInUse','LimitExceeded','RequestLimitExceeded','InternalError','ENOENT','EACCES'].includes(category)) {
    return category
  }
  if (Number.isInteger(error.statusCode)) return '对象存储请求失败 ' + error.statusCode
  return /^[\u4e00-\u9fff]{1,40}$/.test(error.message) ? error.message : '请检查网络、配置与权限'
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2)
    if (args.some(arg => arg !== '--dry-run')) throw Error('部署参数无效')
    const dry = args.includes('--dry-run')
    const result = await deploy(dry ? process.env : await cloudEnv(), dry)
    console.log(result.url ? '部署完成，已写入网关地址。' : '部署预演通过，未发起网络请求。' + JSON.stringify(result))
  } catch (error) {
    console.error('部署未完成，' + deploymentSummary(error))
    process.exitCode = 1
  }
}
