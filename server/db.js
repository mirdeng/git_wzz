import Database from 'better-sqlite3'
import { config, ensureDirs } from './config.js'

ensureDirs()

export const db = new Database(config.dbFile)
db.pragma('journal_mode = WAL')
db.pragma('synchronous = NORMAL')
db.pragma('foreign_keys = ON')
db.pragma('busy_timeout = 8000')

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT UNIQUE,
  phone         TEXT UNIQUE,
  password_hash TEXT,
  display_name  TEXT,
  quota_bytes   INTEGER NOT NULL DEFAULT 10737418240,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ip         TEXT,
  user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS otp_codes (
  id         TEXT PRIMARY KEY,
  target     TEXT NOT NULL,
  purpose    TEXT NOT NULL,
  code_hash  TEXT NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 0,
  consumed   INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ip         TEXT
);
CREATE INDEX IF NOT EXISTS idx_otp_lookup ON otp_codes(target, purpose, consumed);

CREATE TABLE IF NOT EXISTS qr_logins (
  id         TEXT PRIMARY KEY,
  poll_hash  TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'pending',
  user_id    TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS files (
  id           TEXT PRIMARY KEY,
  owner_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  size         INTEGER NOT NULL,
  mime         TEXT NOT NULL DEFAULT 'application/octet-stream',
  visibility   TEXT NOT NULL DEFAULT 'private',
  storage_key  TEXT NOT NULL,
  downloads    INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_files_owner ON files(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_files_public ON files(visibility, created_at DESC);

CREATE TABLE IF NOT EXISTS uploads (
  id           TEXT PRIMARY KEY,
  owner_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  size         INTEGER NOT NULL,
  mime         TEXT NOT NULL DEFAULT 'application/octet-stream',
  visibility   TEXT NOT NULL DEFAULT 'private',
  chunk_size   INTEGER NOT NULL,
  total_chunks INTEGER NOT NULL,
  created_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_uploads_owner ON uploads(owner_id);
`)

/** 用户已用空间（不含已删除文件） */
export function usedBytes(userId) {
  const row = db
    .prepare('SELECT COALESCE(SUM(size), 0) AS used FROM files WHERE owner_id = ?')
    .get(userId)
  return Number(row?.used ?? 0)
}

/** 对外暴露的用户信息（绝不返回密码/手机号明文以外的东西） */
export function publicUser(userId) {
  const row = db
    .prepare(
      'SELECT id, email, phone, display_name, quota_bytes, created_at, password_hash FROM users WHERE id = ?',
    )
    .get(userId)
  if (!row) return null
  return {
    id: row.id,
    email: row.email,
    phone: row.phone,
    displayName: row.display_name,
    quotaBytes: row.quota_bytes,
    usedBytes: usedBytes(row.id),
    createdAt: row.created_at,
    // 是否已设置密码（扫码/验证码注册的账号可能没有，此时改密不需要旧密码）
    hasPassword: Boolean(row.password_hash),
  }
}
