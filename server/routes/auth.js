import express from 'express'
import QRCode from 'qrcode'
import { db, publicUser } from '../db.js'
import { config } from '../config.js'
import { createSession, destroySession, requireAuth, clientIp } from '../auth.js'
import {
  now,
  randomId,
  randomToken,
  sha256,
  hashPassword,
  verifyPassword,
  normalizeEmail,
  normalizePhone,
  rateLimit,
} from '../util.js'
import { sendOtp } from '../sms.js'

export const authRouter = express.Router()

const PHONE_RE = /^1[3-9]\d{9}$/

function fail(res, status, message, code) {
  return res.status(status).json({ error: message, code })
}

function displayNameFromEmail(email) {
  return email.split('@')[0].slice(0, 24)
}

function finishLogin(userId, req, res, extra = {}) {
  createSession(userId, req, res)
  return res.json({ user: publicUser(userId), ...extra })
}

/** 校验并消费验证码 */
function consumeOtp(target, purpose, code) {
  const row = db
    .prepare(
      `SELECT * FROM otp_codes WHERE target = ? AND purpose = ? AND consumed = 0
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get(target, purpose)
  if (!row) return { ok: false, message: '验证码不存在，请先获取验证码' }
  if (row.expires_at <= now()) return { ok: false, message: '验证码已过期，请重新获取' }
  if (row.attempts >= 5) return { ok: false, message: '错误次数过多，请重新获取验证码' }
  if (row.code_hash !== sha256(String(code))) {
    db.prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?').run(row.id)
    return { ok: false, message: '验证码不正确' }
  }
  db.prepare('UPDATE otp_codes SET consumed = 1 WHERE id = ?').run(row.id)
  return { ok: true }
}

// ---------------------------------------------------------------------------
// 基础信息（前端启动时读取，用于限制提示与登录方式展示）
// ---------------------------------------------------------------------------
authRouter.get('/auth/config', (req, res) => {
  res.json({
    limits: { maxFileBytes: config.maxFileBytes, userQuotaBytes: config.userQuotaBytes },
    sms: {
      driver: config.sms.driver,
      // 只有「控制台模式 + 显式允许」才回传验证码，方便你本地测试
      devOtp: config.sms.driver === 'console' && config.sms.allowDevOtp,
      realSms: config.sms.driver !== 'console',
    },
    qrLogin: true,
  })
})

// ---------------------------------------------------------------------------
// 注册 / 登录 / 登出
// ---------------------------------------------------------------------------
authRouter.post('/auth/register', (req, res) => {
  const email = normalizeEmail(req.body?.email)
  const password = String(req.body?.password ?? '')
  const displayName = String(req.body?.displayName ?? '').trim().slice(0, 24)

  if (!email) return fail(res, 400, '请输入正确的邮箱地址', 'INVALID_EMAIL')
  if (password.length < 8) return fail(res, 400, '密码至少 8 位', 'WEAK_PASSWORD')
  if (!rateLimit(`register:${clientIp(req)}`, 10, 60 * 60 * 1000)) {
    return fail(res, 429, '注册过于频繁，请稍后再试', 'RATE_LIMITED')
  }

  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email)
  if (exists) return fail(res, 409, '该邮箱已注册，请直接登录', 'EMAIL_TAKEN')

  const userId = randomId()
  const t = now()
  db.prepare(
    `INSERT INTO users (id, email, password_hash, display_name, quota_bytes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    userId,
    email,
    hashPassword(password),
    displayName || displayNameFromEmail(email),
    config.userQuotaBytes,
    t,
    t,
  )

  return finishLogin(userId, req, res, { registered: true })
})

authRouter.post('/auth/login', (req, res) => {
  const account = String(req.body?.account ?? '').trim()
  const password = String(req.body?.password ?? '')
  if (!account || !password) return fail(res, 400, '请输入账号和密码', 'INVALID_INPUT')

  if (!rateLimit(`login:${clientIp(req)}`, 20, 10 * 60 * 1000)) {
    return fail(res, 429, '登录尝试过于频繁，请稍后再试', 'RATE_LIMITED')
  }

  const email = normalizeEmail(account)
  const phone = normalizePhone(account)
  const user = email
    ? db.prepare('SELECT * FROM users WHERE email = ?').get(email)
    : phone
      ? db.prepare('SELECT * FROM users WHERE phone = ?').get(phone)
      : null

  if (!user || !user.password_hash || !verifyPassword(password, user.password_hash)) {
    return fail(res, 401, '账号或密码不正确', 'BAD_CREDENTIALS')
  }

  return finishLogin(user.id, req, res)
})

authRouter.post('/auth/logout', (req, res) => {
  destroySession(req, res)
  res.json({ ok: true })
})

// ---------------------------------------------------------------------------
// 当前用户
// ---------------------------------------------------------------------------
authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user.id) })
})

authRouter.patch('/me', requireAuth, (req, res) => {
  const name = String(req.body?.displayName ?? '').trim().slice(0, 24)
  if (!name) return fail(res, 400, '昵称不能为空', 'INVALID_INPUT')
  db.prepare('UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?').run(
    name,
    now(),
    req.user.id,
  )
  res.json({ user: publicUser(req.user.id) })
})

// ---------------------------------------------------------------------------
// 修改密码
// ---------------------------------------------------------------------------
authRouter.post('/auth/change-password', requireAuth, (req, res) => {
  const currentPassword = String(req.body?.currentPassword ?? '')
  const newPassword = String(req.body?.newPassword ?? '')
  if (newPassword.length < 8) return fail(res, 400, '新密码至少 8 位', 'WEAK_PASSWORD')

  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id)
  if (!row) return fail(res, 404, '用户不存在', 'NOT_FOUND')

  // 未设置过密码（纯验证码注册的账号）允许直接设置
  if (row.password_hash && !verifyPassword(currentPassword, row.password_hash)) {
    return fail(res, 400, '当前密码不正确', 'BAD_PASSWORD')
  }

  db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
    hashPassword(newPassword),
    now(),
    req.user.id,
  )
  // 让其他设备上的登录状态失效，仅保留当前会话
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(
    req.user.id,
    req.sessionHash || '',
  )
  res.json({ ok: true })
})

// ---------------------------------------------------------------------------
// 短信验证码：发送 / 验证码登录 / 绑定手机号
// ---------------------------------------------------------------------------
authRouter.post('/auth/otp/send', async (req, res) => {
  const rawPhone = String(req.body?.phone ?? '')
  const purpose = req.body?.purpose === 'bind' ? 'bind' : 'login'
  const phone = normalizePhone(rawPhone)
  if (!phone) return fail(res, 400, '请输入正确的手机号', 'INVALID_PHONE')
  if (purpose === 'bind' && !req.user) return fail(res, 401, '请先登录后再绑定手机号', 'UNAUTHORIZED')

  if (purpose === 'bind') {
    const holder = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone)
    if (holder && holder.id !== req.user.id) {
      return fail(res, 409, '该手机号已被其他账号绑定', 'PHONE_TAKEN')
    }
  }

  const ip = clientIp(req)
  if (!rateLimit(`otp:phone:${phone}`, 1, 60 * 1000)) {
    return fail(res, 429, '发送太频繁，请 1 分钟后再试', 'RATE_LIMITED')
  }
  if (!rateLimit(`otp:phone-hour:${phone}`, 10, 60 * 60 * 1000)) {
    return fail(res, 429, '该手机号今日获取次数过多', 'RATE_LIMITED')
  }
  if (!rateLimit(`otp:ip:${ip}`, 20, 60 * 60 * 1000)) {
    return fail(res, 429, '请求过于频繁，请稍后再试', 'RATE_LIMITED')
  }

  const code = String(Math.floor(100000 + Math.random() * 900000))
  const otpId = randomId()
  const t = now()
  db.prepare(
    `INSERT INTO otp_codes (id, target, purpose, code_hash, created_at, expires_at, ip)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(otpId, phone, purpose, sha256(code), t, t + 5 * 60 * 1000, ip)

  try {
    const result = await sendOtp(phone, code, purpose)
    const devOtp = config.sms.driver === 'console' && config.sms.allowDevOtp
    res.json({
      ok: true,
      channel: result.driver,
      expiresIn: 300,
      ...(devOtp ? { devCode: code } : {}),
      message: devOtp
        ? '测试模式：验证码已打印在服务端日志，也已直接返回给前端'
        : '验证码已发送，请注意查收',
    })
  } catch (error) {
    db.prepare('DELETE FROM otp_codes WHERE id = ?').run(otpId)
    console.error('[SMS] 发送失败：', error.message)
    return fail(res, 502, `短信发送失败：${error.message}`, 'SMS_FAILED')
  }
})

authRouter.post('/auth/otp/login', (req, res) => {
  const phone = normalizePhone(String(req.body?.phone ?? ''))
  const code = String(req.body?.code ?? '').trim()
  if (!phone) return fail(res, 400, '请输入正确的手机号', 'INVALID_PHONE')
  if (!/^\d{6}$/.test(code)) return fail(res, 400, '请输入 6 位验证码', 'INVALID_CODE')

  if (!rateLimit(`otpverify:${clientIp(req)}`, 30, 10 * 60 * 1000)) {
    return fail(res, 429, '尝试过于频繁，请稍后再试', 'RATE_LIMITED')
  }

  const result = consumeOtp(phone, 'login', code)
  if (!result.ok) return fail(res, 400, result.message, 'BAD_CODE')

  let user = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone)
  let registered = false
  if (!user) {
    const userId = randomId()
    const t = now()
    db.prepare(
      `INSERT INTO users (id, phone, display_name, quota_bytes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(userId, phone, `用户${phone.slice(-4)}`, config.userQuotaBytes, t, t)
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId)
    registered = true
  }

  return finishLogin(user.id, req, res, { registered })
})

authRouter.post('/auth/otp/bind', requireAuth, (req, res) => {
  const phone = normalizePhone(String(req.body?.phone ?? ''))
  const code = String(req.body?.code ?? '').trim()
  if (!phone) return fail(res, 400, '请输入正确的手机号', 'INVALID_PHONE')
  if (!/^\d{6}$/.test(code)) return fail(res, 400, '请输入 6 位验证码', 'INVALID_CODE')

  const result = consumeOtp(phone, 'bind', code)
  if (!result.ok) return fail(res, 400, result.message, 'BAD_CODE')

  const holder = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone)
  if (holder && holder.id !== req.user.id) {
    return fail(res, 409, '该手机号已被其他账号绑定', 'PHONE_TAKEN')
  }

  db.prepare('UPDATE users SET phone = ?, updated_at = ? WHERE id = ?').run(
    phone,
    now(),
    req.user.id,
  )
  res.json({ user: publicUser(req.user.id) })
})

// ---------------------------------------------------------------------------
// 扫码登录（同一套账号体系：手机端已登录 → 扫码 → 确认 → 电脑端登录）
// ---------------------------------------------------------------------------
const QR_TTL_MS = 120 * 1000

function baseUrl(req) {
  if (config.publicUrl) return config.publicUrl
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0]
  const host = req.headers.host || `localhost:${config.port}`
  return `${proto}://${host}`
}

authRouter.post('/auth/qr/start', async (req, res) => {
  if (!rateLimit(`qr:${clientIp(req)}`, 30, 10 * 60 * 1000)) {
    return fail(res, 429, '请求过于频繁，请稍后再试', 'RATE_LIMITED')
  }
  const id = randomId()
  const pollToken = randomToken(24)
  const t = now()
  db.prepare(
    `INSERT INTO qr_logins (id, poll_hash, status, created_at, expires_at)
     VALUES (?, ?, 'pending', ?, ?)`,
  ).run(id, sha256(pollToken), t, t + QR_TTL_MS)

  const qrUrl = `${baseUrl(req)}/qr/${id}`
  const image = await QRCode.toDataURL(qrUrl, {
    margin: 1,
    width: 360,
    errorCorrectionLevel: 'M',
    color: { dark: '#111827', light: '#ffffff' },
  })

  res.json({ id, pollToken, qrUrl, image, expiresIn: Math.floor(QR_TTL_MS / 1000) })
})

authRouter.get('/auth/qr/:id', (req, res) => {
  const row = db.prepare('SELECT id, status, expires_at FROM qr_logins WHERE id = ?').get(req.params.id)
  if (!row) return fail(res, 404, '二维码不存在或已失效', 'QR_NOT_FOUND')
  if (row.status === 'pending' && row.expires_at <= now()) {
    return res.json({ status: 'expired' })
  }
  res.json({ status: row.status, expiresAt: row.expires_at })
})

authRouter.post('/auth/qr/:id/confirm', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM qr_logins WHERE id = ?').get(req.params.id)
  if (!row) return fail(res, 404, '二维码不存在或已失效', 'QR_NOT_FOUND')
  if (row.expires_at <= now() || row.status !== 'pending') {
    return fail(res, 410, '二维码已失效，请在电脑端刷新后重试', 'QR_EXPIRED')
  }
  db.prepare("UPDATE qr_logins SET status = 'confirmed', user_id = ? WHERE id = ?").run(
    req.user.id,
    row.id,
  )
  res.json({ ok: true, user: { displayName: req.user.displayName, email: req.user.email } })
})

authRouter.get('/auth/qr/:id/status', (req, res) => {
  const token = String(req.query.token || '')
  const row = db.prepare('SELECT * FROM qr_logins WHERE id = ?').get(req.params.id)
  if (!row || !token || row.poll_hash !== sha256(token)) {
    return fail(res, 404, '二维码不存在或已失效', 'QR_NOT_FOUND')
  }
  if (row.status === 'pending' && row.expires_at <= now()) {
    return res.json({ status: 'expired' })
  }
  if (row.status === 'confirmed' && row.user_id) {
    // 扫码确认后，轮询方取走会话；二维码随后作废
    db.prepare("UPDATE qr_logins SET status = 'consumed' WHERE id = ?").run(row.id)
    createSession(row.user_id, req, res)
    return res.json({ status: 'confirmed', user: publicUser(row.user_id) })
  }
  return res.json({ status: row.status })
})

export { PHONE_RE }
