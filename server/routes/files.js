import express from 'express'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { db, usedBytes } from '../db.js'
import { config } from '../config.js'
import { requireAuth } from '../auth.js'
import { now, randomId, safeDisplayName } from '../util.js'

export const filesRouter = express.Router()

const MIME_FALLBACK = 'application/octet-stream'

function fail(res, status, message, code) {
  return res.status(status).json({ error: message, code })
}

function toFileDto(row, ownerName) {
  return {
    id: row.id,
    name: row.name,
    size: row.size,
    mime: row.mime,
    visibility: row.visibility,
    downloads: row.downloads,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ownerId: row.owner_id,
    ...(ownerName !== undefined ? { ownerName } : {}),
  }
}

function uploadDir(uploadId) {
  return path.join(config.tmpDir, uploadId)
}

function chunkPath(uploadId, index) {
  return path.join(uploadDir(uploadId), `${index}.part`)
}

function filePath(storageKey) {
  // storageKey 只由服务端生成（userId/fileId），不接受客户端输入
  return path.join(config.filesDir, storageKey)
}

function expectedChunkSize(upload, index) {
  const isLast = index === upload.total_chunks - 1
  return isLast ? upload.size - upload.chunk_size * (upload.total_chunks - 1) : upload.chunk_size
}

// ---------------------------------------------------------------------------
// 我的文件列表
// ---------------------------------------------------------------------------
filesRouter.get('/files', requireAuth, (req, res) => {
  const rows = db
    .prepare('SELECT * FROM files WHERE owner_id = ? ORDER BY created_at DESC LIMIT 1000')
    .all(req.user.id)
  const used = usedBytes(req.user.id)
  res.json({
    files: rows.map((row) => toFileDto(row)),
    usage: { used, quota: req.user.quotaBytes },
  })
})

// ---------------------------------------------------------------------------
// 上传：初始化 → 分片 → 合并
// ---------------------------------------------------------------------------
filesRouter.post('/files/upload/init', requireAuth, async (req, res) => {
  const name = safeDisplayName(req.body?.name)
  const size = Number(req.body?.size)
  const rawMime = String(req.body?.mime || '')
  const mime = rawMime.includes('/') ? rawMime.slice(0, 120) : MIME_FALLBACK
  const visibility = req.body?.visibility === 'public' ? 'public' : 'private'

  if (!name) return fail(res, 400, '文件名为空或不合法', 'INVALID_NAME')
  if (!Number.isSafeInteger(size) || size <= 0) return fail(res, 400, '文件大小不合法', 'INVALID_SIZE')
  if (size > config.maxFileBytes) {
    return fail(
      res,
      413,
      `单个文件不能超过 ${(config.maxFileBytes / 1024 ** 3).toFixed(0)}GB`,
      'FILE_TOO_LARGE',
    )
  }

  const used = usedBytes(req.user.id)
  if (used + size > req.user.quotaBytes) {
    return fail(
      res,
      413,
      `空间不足：已用 ${(used / 1024 ** 3).toFixed(2)}GB，配额 ${(req.user.quotaBytes / 1024 ** 3).toFixed(0)}GB`,
      'QUOTA_EXCEEDED',
    )
  }

  // 防止同一账号堆积大量未完成的上传任务占满磁盘
  const activeUploads = db
    .prepare('SELECT COUNT(*) AS c FROM uploads WHERE owner_id = ?')
    .get(req.user.id).c
  if (activeUploads >= 20) {
    return fail(res, 429, '未完成的上传任务过多，请先完成或取消一些上传', 'TOO_MANY_UPLOADS')
  }

  // 分片 + 合并需要约 2 倍空间，提前检查磁盘余量
  try {
    const stat = await fsp.statfs(config.dataDir)
    const free = Number(stat.bfree) * Number(stat.bsize)
    if (free < size * 2 + 256 * 1024 * 1024) {
      return fail(res, 507, '服务器磁盘空间不足，请联系管理员扩容', 'NO_DISK_SPACE')
    }
  } catch {
    /* 某些文件系统不支持 statfs，跳过检查 */
  }

  const uploadId = randomId()
  const chunkSize = config.chunkSize
  const totalChunks = Math.max(1, Math.ceil(size / chunkSize))
  const t = now()

  db.prepare(
    `INSERT INTO uploads (id, owner_id, name, size, mime, visibility, chunk_size, total_chunks, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(uploadId, req.user.id, name, size, mime, visibility, chunkSize, totalChunks, t)

  await fsp.mkdir(uploadDir(uploadId), { recursive: true })

  res.json({ uploadId, chunkSize, totalChunks, size, name, visibility })
})

async function readChunk(req, tmpPath, expected) {
  await new Promise((resolve, reject) => {
    const ws = fs.createWriteStream(tmpPath)
    let received = 0
    let stopped = false

    req.on('data', (buf) => {
      received += buf.length
      if (received > expected && !stopped) {
        stopped = true
        req.unpipe(ws)
        ws.destroy(new Error('chunk too large'))
      }
    })
    req.on('aborted', () => {
      ws.destroy()
      reject(new Error('上传中断'))
    })
    req.on('error', (error) => {
      ws.destroy()
      reject(error)
    })
    req.pipe(ws)
    ws.on('error', (error) => reject(error))
    ws.on('finish', () => {
      if (stopped) return reject(new Error('分片大小超出预期'))
      if (received !== expected) {
        return reject(new Error(`分片大小不匹配：收到 ${received}，预期 ${expected}`))
      }
      resolve()
    })
  })
}

filesRouter.put('/files/upload/:uploadId/chunk', requireAuth, async (req, res) => {
  const upload = db
    .prepare('SELECT * FROM uploads WHERE id = ? AND owner_id = ?')
    .get(req.params.uploadId, req.user.id)
  if (!upload) return fail(res, 404, '上传任务不存在或已失效', 'UPLOAD_NOT_FOUND')

  const index = Number(req.query.index)
  if (!Number.isInteger(index) || index < 0 || index >= upload.total_chunks) {
    return fail(res, 400, '分片序号不合法', 'INVALID_INDEX')
  }

  const expected = expectedChunkSize(upload, index)
  const tmpPath = chunkPath(upload.id, index)

  try {
    await readChunk(req, tmpPath, expected)
  } catch (error) {
    await fsp.rm(tmpPath, { force: true }).catch(() => {})
    return fail(res, 400, error.message || '分片上传失败', 'CHUNK_FAILED')
  }

  const entries = await fsp.readdir(uploadDir(upload.id)).catch(() => [])
  res.json({ ok: true, index, received: entries.length, total: upload.total_chunks })
})

filesRouter.get('/files/upload/:uploadId', requireAuth, async (req, res) => {
  const upload = db
    .prepare('SELECT * FROM uploads WHERE id = ? AND owner_id = ?')
    .get(req.params.uploadId, req.user.id)
  if (!upload) return fail(res, 404, '上传任务不存在或已失效', 'UPLOAD_NOT_FOUND')
  const entries = await fsp.readdir(uploadDir(upload.id)).catch(() => [])
  const received = entries
    .filter((name) => name.endsWith('.part'))
    .map((name) => Number.parseInt(name, 10))
    .filter((n) => Number.isInteger(n))
    .sort((a, b) => a - b)
  res.json({
    upload: {
      id: upload.id,
      name: upload.name,
      size: upload.size,
      visibility: upload.visibility,
      chunkSize: upload.chunk_size,
      totalChunks: upload.total_chunks,
    },
    received,
  })
})

filesRouter.post('/files/upload/:uploadId/complete', requireAuth, async (req, res) => {
  const upload = db
    .prepare('SELECT * FROM uploads WHERE id = ? AND owner_id = ?')
    .get(req.params.uploadId, req.user.id)
  if (!upload) return fail(res, 404, '上传任务不存在或已失效', 'UPLOAD_NOT_FOUND')

  const dir = uploadDir(upload.id)
  try {
    // 1) 校验分片完整性
    for (let i = 0; i < upload.total_chunks; i += 1) {
      const stat = await fsp.stat(chunkPath(upload.id, i))
      if (stat.size !== expectedChunkSize(upload, i)) {
        return fail(res, 400, `第 ${i + 1} 个分片不完整，请重试`, 'CHUNK_INCOMPLETE')
      }
    }

    // 2) 再次校验配额与磁盘
    const used = usedBytes(req.user.id)
    if (used + upload.size > req.user.quotaBytes) {
      return fail(res, 413, '空间不足，无法完成上传', 'QUOTA_EXCEEDED')
    }
    try {
      const stat = await fsp.statfs(config.dataDir)
      const free = Number(stat.bfree) * Number(stat.bsize)
      if (free < upload.size) return fail(res, 507, '服务器磁盘空间不足', 'NO_DISK_SPACE')
    } catch {
      /* 忽略 */
    }

    // 3) 合并
    const fileId = randomId()
    const storageKey = `${req.user.id}/${fileId}`
    const finalPath = filePath(storageKey)
    await fsp.mkdir(path.dirname(finalPath), { recursive: true })

    const out = fs.createWriteStream(finalPath)
    try {
      for (let i = 0; i < upload.total_chunks; i += 1) {
        await new Promise((resolve, reject) => {
          const rs = fs.createReadStream(chunkPath(upload.id, i))
          rs.on('error', reject)
          rs.on('end', resolve)
          rs.pipe(out, { end: false })
        })
      }
      await new Promise((resolve, reject) => {
        out.end((error) => (error ? reject(error) : resolve()))
      })
    } catch (error) {
      out.destroy()
      await fsp.rm(finalPath, { force: true }).catch(() => {})
      throw error
    }

    const stat = await fsp.stat(finalPath)
    if (stat.size !== upload.size) {
      await fsp.rm(finalPath, { force: true }).catch(() => {})
      return fail(res, 500, '文件合并后大小不一致，请重新上传', 'SIZE_MISMATCH')
    }

    const t = now()
    db.prepare(
      `INSERT INTO files (id, owner_id, name, size, mime, visibility, storage_key, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      fileId,
      req.user.id,
      upload.name,
      upload.size,
      upload.mime,
      upload.visibility,
      storageKey,
      t,
      t,
    )
    db.prepare('DELETE FROM uploads WHERE id = ?').run(upload.id)
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {})

    const row = db.prepare('SELECT * FROM files WHERE id = ?').get(fileId)
    res.json({ file: toFileDto(row), usage: { used: usedBytes(req.user.id), quota: req.user.quotaBytes } })
  } catch (error) {
    console.error('[upload] 合并失败：', error.message)
    return fail(res, 500, '文件合并失败，请重试', 'MERGE_FAILED')
  }
})

filesRouter.delete('/files/upload/:uploadId', requireAuth, async (req, res) => {
  const upload = db
    .prepare('SELECT * FROM uploads WHERE id = ? AND owner_id = ?')
    .get(req.params.uploadId, req.user.id)
  if (!upload) return res.json({ ok: true })
  db.prepare('DELETE FROM uploads WHERE id = ?').run(upload.id)
  await fsp.rm(uploadDir(upload.id), { recursive: true, force: true }).catch(() => {})
  res.json({ ok: true })
})

// ---------------------------------------------------------------------------
// 文件操作：改名 / 切换可见性 / 删除
// ---------------------------------------------------------------------------
filesRouter.patch('/files/:id', requireAuth, (req, res) => {
  const row = db
    .prepare('SELECT * FROM files WHERE id = ? AND owner_id = ?')
    .get(req.params.id, req.user.id)
  if (!row) return fail(res, 404, '文件不存在', 'NOT_FOUND')

  const updates = []
  const values = []

  if (req.body?.name !== undefined) {
    const name = safeDisplayName(req.body.name)
    if (!name) return fail(res, 400, '文件名不合法', 'INVALID_NAME')
    updates.push('name = ?')
    values.push(name)
  }
  if (req.body?.visibility !== undefined) {
    const visibility = req.body.visibility === 'public' ? 'public' : 'private'
    updates.push('visibility = ?')
    values.push(visibility)
  }
  if (!updates.length) return fail(res, 400, '没有需要修改的内容', 'NO_CHANGES')

  updates.push('updated_at = ?')
  values.push(now(), row.id)
  db.prepare(`UPDATE files SET ${updates.join(', ')} WHERE id = ?`).run(...values)

  res.json({ file: toFileDto(db.prepare('SELECT * FROM files WHERE id = ?').get(row.id)) })
})

filesRouter.delete('/files/:id', requireAuth, async (req, res) => {
  const row = db
    .prepare('SELECT * FROM files WHERE id = ? AND owner_id = ?')
    .get(req.params.id, req.user.id)
  if (!row) return fail(res, 404, '文件不存在', 'NOT_FOUND')

  db.prepare('DELETE FROM files WHERE id = ?').run(row.id)
  await fsp.rm(filePath(row.storage_key), { force: true }).catch(() => {})
  res.json({ ok: true, usage: { used: usedBytes(req.user.id), quota: req.user.quotaBytes } })
})

// ---------------------------------------------------------------------------
// 下载（支持 Range，便于大文件续传 / 边下边播）
// ---------------------------------------------------------------------------
function contentDisposition(name, inline) {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  return `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`
}

export function streamFile(req, res, row, { inline = false, count = false } = {}) {
  const abs = filePath(row.storage_key)
  let stat
  try {
    stat = fs.statSync(abs)
  } catch {
    return fail(res, 404, '文件已丢失', 'FILE_MISSING')
  }

  if (count) {
    db.prepare('UPDATE files SET downloads = downloads + 1 WHERE id = ?').run(row.id)
  }

  res.setHeader('Content-Type', row.mime || MIME_FALLBACK)
  res.setHeader('Accept-Ranges', 'bytes')
  res.setHeader('Content-Disposition', contentDisposition(row.name, inline))
  res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate')
  res.setHeader('X-Content-Type-Options', 'nosniff')

  const range = req.headers.range
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
    if (!match || (!match[1] && !match[2])) {
      res.setHeader('Content-Range', `bytes */${stat.size}`)
      return res.status(416).end()
    }
    let start
    let end
    if (!match[1]) {
      // bytes=-500 → 最后 500 字节
      const suffix = Number(match[2])
      start = Math.max(0, stat.size - suffix)
      end = stat.size - 1
    } else {
      start = Number(match[1])
      end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1
    }
    if (start > end || start >= stat.size) {
      res.setHeader('Content-Range', `bytes */${stat.size}`)
      return res.status(416).end()
    }
    res.status(206)
    res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`)
    res.setHeader('Content-Length', String(end - start + 1))
    return fs.createReadStream(abs, { start, end }).pipe(res)
  }

  res.setHeader('Content-Length', String(stat.size))
  return fs.createReadStream(abs).pipe(res)
}

filesRouter.get('/files/:id/download', requireAuth, (req, res) => {
  const row = db
    .prepare('SELECT * FROM files WHERE id = ? AND owner_id = ?')
    .get(req.params.id, req.user.id)
  if (!row) return fail(res, 404, '文件不存在', 'NOT_FOUND')
  streamFile(req, res, row, { inline: req.query.inline === '1' })
})

// ---------------------------------------------------------------------------
// 公开文件（开源区）：任何人可浏览、可下载
// ---------------------------------------------------------------------------
export const publicRouter = express.Router()

publicRouter.get('/public/files', async (req, res) => {
  const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1)
  const pageSize = Math.min(60, Math.max(1, Number.parseInt(String(req.query.pageSize ?? '24'), 10) || 24))
  const keyword = String(req.query.q ?? '').trim().slice(0, 60)
  const escaped = keyword.replace(/[\\%_]/g, (c) => `\\${c}`)
  const like = `%${escaped}%`

  const where = keyword
    ? "WHERE f.visibility = 'public' AND f.name LIKE ? ESCAPE '\\'"
    : "WHERE f.visibility = 'public'"
  const params = keyword ? [like] : []

  const total = db
    .prepare(`SELECT COUNT(*) AS c FROM files f ${where}`)
    .get(...params).c

  const rows = db
    .prepare(
      `SELECT f.*, u.display_name FROM files f JOIN users u ON u.id = f.owner_id
       ${where} ORDER BY f.created_at DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, pageSize, (page - 1) * pageSize)

  res.json({
    files: rows.map((row) =>
      toFileDto(row, row.display_name || `用户${String(row.owner_id).slice(0, 6)}`),
    ),
    total,
    page,
    pageSize,
  })
})

publicRouter.get('/public/files/:id', (req, res) => {
  const row = db
    .prepare(
      `SELECT f.*, u.display_name FROM files f JOIN users u ON u.id = f.owner_id
       WHERE f.id = ? AND f.visibility = 'public'`,
    )
    .get(req.params.id)
  if (!row) return fail(res, 404, '文件不存在或未公开', 'NOT_FOUND')
  res.json({ file: toFileDto(row, row.display_name || '匿名用户') })
})

// 公开文件的直链下载：/f/:id（无需登录）
export const downloadRouter = express.Router()

downloadRouter.get('/f/:id', (req, res) => {
  const row = db.prepare("SELECT * FROM files WHERE id = ? AND visibility = 'public'").get(req.params.id)
  if (!row) return fail(res, 404, '文件不存在或未公开', 'NOT_FOUND')
  streamFile(req, res, row, { inline: req.query.inline === '1', count: !req.headers.range })
})

// 定期清理超过 24 小时的未完成上传
export function startUploadCleanup() {
  const run = async () => {
    const cutoff = now() - 24 * 60 * 60 * 1000
    const stale = db.prepare('SELECT id FROM uploads WHERE created_at < ?').all(cutoff)
    for (const row of stale) {
      db.prepare('DELETE FROM uploads WHERE id = ?').run(row.id)
      await fsp.rm(uploadDir(row.id), { recursive: true, force: true }).catch(() => {})
    }
  }
  run().catch(() => {})
  setInterval(run, 60 * 60 * 1000).unref()
}
