import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export const TOTP_STEP_MS = 30000
export const TOTP_VALIDITY_MS = 100000
export const TOTP_REPLAY_TTL_MS = 130000
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

function normalize(secret) {
  const text = typeof secret === 'string' ? secret.replace(/[\s-]/g, '') : ''
  // 每 16 个 Base32 字符恰好解出 10 字节。
  if (!/^[A-Za-z2-7]{16,}$/.test(text)) throw Error('动态码密钥格式无效')
  return text.toUpperCase()
}

export function base32Decode(secret) {
  const text = normalize(secret)
  const bytes = Buffer.alloc(Math.floor(text.length * 5 / 8))
  let value = 0, bits = 0, index = 0
  for (const char of text) {
    value = (value << 5) | alphabet.indexOf(char)
    bits += 5
    if (bits >= 8) {
      bits -= 8
      bytes[index++] = value >>> bits
    }
  }
  return bytes
}

export function generateTotpSecret() {
  let value = 0, bits = 0, secret = ''
  for (const byte of randomBytes(20)) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      bits -= 5
      secret += alphabet[(value >>> bits) & 31]
    }
  }
  return secret
}

export function totpCode(counter, secretBytes) {
  const step = Buffer.alloc(8)
  step.writeBigUInt64BE(BigInt(counter))
  const hash = createHmac('sha1', secretBytes).update(step).digest()
  const number = hash.readUInt32BE(hash[19] & 15) & 0x7fffffff
  return String(number % 1000000).padStart(6, '0')
}

export function currentTotp(secret, now = Date.now()) {
  const counter = Math.floor(now / TOTP_STEP_MS)
  const code = totpCode(counter, base32Decode(secret))
  const remainingSec = Math.max(0, Math.ceil((counter * TOTP_STEP_MS + TOTP_VALIDITY_MS - now) / 1000))
  return { code, counter, remainingSec }
}

export function matchingTotpCounter(code, secret, now = Date.now()) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null
  const bytes = base32Decode(secret)
  const input = Buffer.from(code)
  const counter = Math.floor(now / TOTP_STEP_MS)
  for (let c = counter; c >= 0 && now < c * TOTP_STEP_MS + TOTP_VALIDITY_MS; c--) {
    if (timingSafeEqual(input, Buffer.from(totpCode(c, bytes)))) return c
  }
  return null
}

export function totpUri(secret, { issuer = '盐湖之下', account = '教师端' } = {}) {
  const label = encodeURIComponent(issuer) + ':' + encodeURIComponent(account)
  const params = new URLSearchParams({ secret: normalize(secret), issuer, algorithm: 'SHA1',
    digits: 6, period: TOTP_STEP_MS / 1000 })
  return 'otpauth://totp/' + label + '?' + params
}
