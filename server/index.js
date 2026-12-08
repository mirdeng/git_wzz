import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { config, ROOT } from './config.js'
import { db } from './db.js'
import { attachSession, originGuard } from './auth.js'
import { authRouter } from './routes/auth.js'
import { filesRouter, publicRouter, downloadRouter, startUploadCleanup } from './routes/files.js'

const app = express()
app.disable('x-powered-by')
app.set('trust proxy', true)

const distDir = path.join(ROOT, 'dist')
const hasDist = fs.existsSync(path.join(distDir, 'index.html'))

// ---- 基础安全响应头 ----
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()')
  if (hasDist) {
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "img-src 'self' data: blob:",
        "style-src 'self' 'unsafe-inline'",
        "script-src 'self'",
        "connect-src 'self'",
        "font-src 'self' data:",
        "object-src 'none'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; '),
    )
  }
  next()
})

app.use(originGuard)
app.use(express.json({ limit: '1mb' }))

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: Date.now(), version: '1.0.0' })
})

app.use('/api', attachSession, authRouter, filesRouter, publicRouter)
app.use(downloadRouter)

// ---- 前端静态资源 ----
if (hasDist) {
  app.use(
    express.static(distDir, {
      index: false,
      setHeaders: (res, filePath) => {
        if (/\/assets\//.test(filePath)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
        }
      },
    }),
  )
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/f/')) return next()
    res.setHeader('Cache-Control', 'no-cache')
    res.sendFile(path.join(distDir, 'index.html'))
  })
} else {
  app.get('/', (_req, res) => {
    res
      .status(200)
      .type('html')
      .send(
        `<h2>云匣 后端已启动</h2>
         <p>前端尚未构建：请运行 <code>npm run build</code>，或开发模式使用 <code>npm run dev</code>（前端 5173 端口）。</p>`,
      )
  })
}

app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: '接口不存在', code: 'NOT_FOUND' })
  }
  res.status(404).type('text').send('Not Found')
})

// ---- 统一错误处理 ----
app.use((error, _req, res, _next) => {
  console.error('[server]', error)
  if (res.headersSent) return
  res.status(500).json({ error: '服务器内部错误', code: 'INTERNAL_ERROR' })
})

const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(`\n云匣 CloudBox 已启动 → http://localhost:${config.port}`)
  console.log(`  数据目录: ${config.dataDir}`)
  console.log(`  单文件上限: ${(config.maxFileBytes / 1024 ** 3).toFixed(1)} GB`)
  console.log(`  每人配额: ${(config.userQuotaBytes / 1024 ** 3).toFixed(1)} GB`)
  console.log(`  短信驱动: ${config.sms.driver}${config.sms.driver === 'console' ? '（验证码打在日志里）' : ''}`)
  console.log(`  前端产物: ${hasDist ? '已构建，直接访问根路径' : '未构建（开发模式请用 npm run dev）'}\n`)
})

// 大文件上传/下载需要长连接，关闭请求超时
server.requestTimeout = 0
server.headersTimeout = 65_000
server.keepAliveTimeout = 72_000

startUploadCleanup()

const shutdown = () => {
  console.log('\n正在关闭服务…')
  server.close(() => {
    try {
      db.close()
    } catch {
      /* ignore */
    }
    process.exit(0)
  })
  setTimeout(() => process.exit(0), 5000).unref()
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
process.on('unhandledRejection', (reason) => console.error('[unhandledRejection]', reason))
