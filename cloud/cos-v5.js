import { createHash, createHmac } from 'node:crypto'

const encode = value => encodeURIComponent(value).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())
const sha1 = text => createHash('sha1').update(text).digest('hex')
const hmac = (key, text) => createHmac('sha1', key).update(text).digest('hex')
const xmlText = text => text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name) =>
  ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[name])

function canonical(fields) {
  const values = Object.fromEntries(Object.entries(fields).map(([key, value]) => [encode(key).toLowerCase(), encode(value)]))
  const keys = Object.keys(values).sort()
  return [keys.join(';'), keys.map(key => key + '=' + values[key]).join('&')]
}

export function createCosClient({ secretId, secretKey, bucket, region, endpoint, fetch = globalThis.fetch,
  now = Date.now }) {
  if (!secretId || !secretKey || !endpoint && (!bucket || !region)) throw Error('缺少对象存储配置')
  const base = new URL(endpoint || `https://${bucket}.cos.${region}.myqcloud.com`)
  function signed(method, key, query = {}, headers = {}, seconds = 600) {
    if (key.split('/').some(s => s === '.' || s === '..') || !Number.isSafeInteger(seconds) || seconds < 1) {
      throw RangeError('对象路径或有效期无效')
    }
    const path = decodeURIComponent(base.pathname.replace(/\/$/, '')) + '/' + key
    const [params, qs] = canonical(query)
    const [names, hs] = canonical({ host: base.host, ...headers })
    const start = Math.floor(now() / 1000)
    const time = start + ';' + (start + seconds)
    const request = [method.toLowerCase(), path, qs, hs, ''].join('\n')
    const signature = hmac(hmac(secretKey, time), 'sha1\n' + time + '\n' + sha1(request) + '\n')
    const auth = { 'q-sign-algorithm': 'sha1', 'q-ak': secretId, 'q-sign-time': time, 'q-key-time': time,
      'q-header-list': names, 'q-url-param-list': params, 'q-signature': signature }
    const url = base.origin + path.split('/').map(encode).join('/') + (qs ? '?' + qs : '')
    return { url, auth }
  }

  async function request(method, key, { query, headers = {}, body } = {}) {
    const { url, auth } = signed(method, key, query, headers)
    const Authorization = Object.entries(auth).map(([k, v]) => k + '=' + v).join('&')
    const response = await fetch(url, { method, headers: { ...headers, Authorization }, body,
      redirect: 'error', signal: AbortSignal.timeout(15000) })
    if (response.status === 404 && ['HEAD', 'GET'].includes(method) && !query) return null
    if (response.status === 409 && headers['x-cos-forbid-overwrite'] &&
        /<Code>FileAlreadyExists<\/Code>/.test(await response.text())) {
      throw Object.assign(Error('对象已存在'), { statusCode: 409, code: 'FileAlreadyExists' })
    }
    if (!response.ok) throw Object.assign(Error('对象存储请求失败'), { statusCode: response.status })
    return response
  }

  async function putObject(key, body, { contentType = 'application/octet-stream', cacheControl = 'private, no-store',
    ifNoneMatch } = {}) {
    const headers = { 'Content-Type': contentType, 'Cache-Control': cacheControl }
    if (ifNoneMatch) headers['If-None-Match'] = ifNoneMatch
    // COS 原生禁止覆盖仅适用于未开启版本控制的桶。
    if (ifNoneMatch === '*') headers['x-cos-forbid-overwrite'] = 'true'
    const response = await request('PUT', key, { body, headers })
    if (ifNoneMatch === '*' && response.headers.has('x-cos-version-id')) throw Error('版本桶不支持禁止覆盖')
  }
  async function getObject(key) {
    const response = await request('GET', key)
    return response && Buffer.from(await response.arrayBuffer())
  }
  async function headObject(key) {
    const response = await request('HEAD', key)
    return response && { size: Number(response.headers.get('content-length')), contentType: response.headers.get('content-type') }
  }
  async function listObjects(prefix = '') {
    const keys = []
    let marker = ''
    do {
      const query = { prefix, 'max-keys': 1000, ...(marker && { marker }) }
      const xml = await (await request('GET', '', { query })).text()
      const page = Array.from(xml.matchAll(/<Key>(.*?)<\/Key>/gs), match => xmlText(match[1]))
      keys.push(...page)
      if (!/<IsTruncated>true<\/IsTruncated>/.test(xml)) break
      const next = xmlText(xml.match(/<NextMarker>(.*?)<\/NextMarker>/s)?.[1] || '') || page.at(-1)
      if (!next || marker && Buffer.compare(Buffer.from(next), Buffer.from(marker)) <= 0) throw Error('对象列表分页无效')
      marker = next
    } while (marker)
    return keys
  }
  function presignGet(key, expiresSec = 600) {
    const { url, auth } = signed('GET', key, {}, {}, expiresSec)
    return url + '?' + new URLSearchParams(auth)
  }
  // 建桶和跨域设置只由部署器调用。
  async function createBucket() {
    await request('PUT', '', { headers: { 'x-cos-acl': 'private' } })
  }
  async function setCors(xml) {
    await request('PUT', '', { query: { cors: '' }, body: xml, headers: {
      'Content-Type': 'application/xml', 'Content-MD5': createHash('md5').update(xml).digest('base64') } })
  }
  return { ...objects(putObject, getObject), headObject, listObjects, presignGet, createBucket, setCors,
    deleteObject: async key => { await request('DELETE', key) } }
}

function objects(putObject, getObject) {
  return { putObject, getObject,
    putJson: (key, data, options) => putObject(key, JSON.stringify(data), {
      ...options, contentType: 'application/json; charset=utf-8' }),
    async getJson(key) {
      const bytes = await getObject(key)
      return bytes === null ? null : JSON.parse(bytes.toString('utf8'))
    } }
}

export function createMemoryCos() {
  const data = new Map()
  const get = async key => data.has(key) ? Buffer.from(data.get(key).body) : null
  const put = async (key, body, options = {}) => {
    if (options.ifNoneMatch === '*' && data.has(key)) {
      throw Object.assign(Error('对象已存在'), { statusCode: 412, code: 'PreconditionFailed' })
    }
    data.set(key, { body: Buffer.from(body), ...options })
  }
  return { ...objects(put, get),
    headObject: async key => data.has(key) ? { size: data.get(key).body.length, contentType: data.get(key).contentType } : null,
    deleteObject: async key => data.delete(key),
    listObjects: async (prefix = '') => [...data.keys()].filter(key => key.startsWith(prefix)).sort(),
    presignGet: (key, seconds = 600) => 'https://memory.invalid/' + key.split('/').map(encode).join('/') +
      '?q-sign-algorithm=sha1&expires=' + seconds }
}
