import { db } from './db.js'
import { config } from './config.js'
import { now, randomToken, sha256, parseCookies } from './util.js'

export const SESSION_COOKIE = 'cb_session'

export function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for']
  const ip = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim()
      : req.socket?.remoteAddress
  return (ip || '').replace(/^::ffff:/, '').slice(0, 64)
}

export function createSession(userId, req, res) {
  const token = randomToken(32)
  const expiresAt = now() + config.sessionTtlMs
  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, created_at, expires_at, ip, user_agent)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    sha256(token),
    userId,
    now(),
    expiresAt,
    clientIp(req),
    String(req.headers['user-agent'] || '').slice(0, 200),
  )
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
    maxAge: config.sessionTtlMs,
  })
  return token
}

export function destroySession(req, res) {
  const token = parseCookies(req.headers.cookie || '')[SESSION_COOKIE]
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token))
  }
  res.clearCookie(SESSION_COOKIE, { path: '/' })
}

/** 解析会话，挂到 req.user / req.session 上（不强制登录） */
export function attachSession(req, _res, next) {
  const token = parseCookies(req.headers.cookie || '')[SESSION_COOKIE]
  if (!token) return next()
  const row = db
    .prepare(
      `SELECT s.token_hash, s.expires_at, u.id, u.email, u.phone, u.display_name, u.quota_bytes
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
    )
    .get(sha256(token))
  if (!row) return next()
  if (row.expires_at <= now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(row.token_hash)
    return next()
  }
  req.user = {
    id: row.id,
    email: row.email,
    phone: row.phone,
    displayName: row.display_name,
    quotaBytes: row.quota_bytes,
  }
  req.sessionHash = row.token_hash
  next()
}

export function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: '请先登录', code: 'UNAUTHORIZED' })
  }
  next()
}

/** 变更类请求的简单 CSRF 防护：有 Origin 时必须同源 */
export function originGuard(req, res, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next()
  const origin = req.headers.origin
  if (!origin) return next()
  let host = ''
  try {
    host = new URL(origin).host
  } catch {
    return res.status(403).json({ error: '非法的请求来源', code: 'BAD_ORIGIN' })
  }
  const allowedHosts = new Set([req.headers.host])
  if (config.publicUrl) {
    try {
      allowedHosts.add(new URL(config.publicUrl).host)
    } catch {
      /* 忽略非法 PUBLIC_URL */
    }
  }
  if (!allowedHosts.has(host)) {
    return res.status(403).json({ error: '非法的请求来源', code: 'BAD_ORIGIN' })
  }
  next()
}

// 定期清理过期会话 / 过期验证码 / 过期二维码
setInterval(() => {
  const t = now()
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(t)
  db.prepare('DELETE FROM otp_codes WHERE expires_at < ?').run(t - 24 * 60 * 60 * 1000)
  db.prepare('DELETE FROM qr_logins WHERE expires_at < ?').run(t - 10 * 60 * 1000)
}, 10 * 60 * 1000).unref()
