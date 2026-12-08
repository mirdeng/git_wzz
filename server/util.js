import crypto from 'node:crypto'

export const now = () => Date.now()

export function randomId() {
  return crypto.randomUUID().replace(/-/g, '')
}

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url')
}

export function sha256(input) {
  return crypto.createHash('sha256').update(input).digest('hex')
}

// scrypt 参数：N=16384, r=8, p=1（约 16MB 内存，单次 ~50ms）
const SCRYPT = { N: 16384, r: 8, p: 1 }

export function hashPassword(password) {
  const salt = crypto.randomBytes(16)
  const hash = crypto.scryptSync(password, salt, 64, SCRYPT)
  return `s1$${salt.toString('base64url')}$${hash.toString('base64url')}`
}

export function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string') return false
  const parts = stored.split('$')
  if (parts.length !== 3 || parts[0] !== 's1') return false
  try {
    const salt = Buffer.from(parts[1], 'base64url')
    const expected = Buffer.from(parts[2], 'base64url')
    const actual = crypto.scryptSync(password, salt, 64, SCRYPT)
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual)
  } catch {
    return false
  }
}

export function parseCookies(header = '') {
  const out = {}
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx < 0) continue
    const key = part.slice(0, idx).trim()
    if (!key) continue
    out[key] = decodeURIComponent(part.slice(idx + 1).trim())
  }
  return out
}

export function normalizePhone(input) {
  if (typeof input !== 'string') return null
  const digits = input.replace(/[\s-]/g, '').replace(/^\+?86/, '')
  return /^1[3-9]\d{9}$/.test(digits) ? digits : null
}

export function normalizeEmail(input) {
  if (typeof input !== 'string') return null
  const email = input.trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 190 ? email : null
}

/** 只用于展示的文件名清洗：去掉路径分隔符与控制字符，避免任何路径注入 */
export function safeDisplayName(name) {
  if (typeof name !== 'string') return null
  const cleaned = name
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/]/g, '_')
    .replace(/^\.+/, '')
    .trim()
  if (!cleaned) return null
  return cleaned.length > 180 ? cleaned.slice(0, 180) : cleaned
}

export function formatBytes(bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = Number(bytes) || 0
  let i = 0
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024
    i++
  }
  return `${value >= 100 || i === 0 ? Math.round(value) : value.toFixed(1)} ${units[i]}`
}

// ---- 简单的内存限流（单机部署足够；多机请换成 Redis）----
const buckets = new Map()

/**
 * @returns {boolean} true 表示放行
 */
export function rateLimit(key, limit, windowMs) {
  const t = Date.now()
  const entry = buckets.get(key)
  if (!entry || entry.resetAt <= t) {
    buckets.set(key, { count: 1, resetAt: t + windowMs })
    return true
  }
  if (entry.count >= limit) return false
  entry.count += 1
  return true
}

// 定期清理过期限流桶，避免内存增长
setInterval(() => {
  const t = Date.now()
  for (const [key, entry] of buckets) {
    if (entry.resetAt <= t) buckets.delete(key)
  }
}, 60_000).unref()

export function pick(obj, keys) {
  const out = {}
  for (const key of keys) {
    if (obj && obj[key] !== undefined && obj[key] !== null) out[key] = obj[key]
  }
  return out
}
