import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const ROOT = path.resolve(__dirname, '..')

// ---- 极简 .env 加载（不引入 dotenv，Node 20+ 也无需 --env-file）----
const envFile = path.join(ROOT, '.env')
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$/.exec(line)
    if (!m) continue
    const key = m[1]
    if (process.env[key] !== undefined) continue
    let value = m[2].trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    process.env[key] = value
  }
}

const int = (value, fallback) => {
  const n = Number.parseInt(value ?? '', 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || './data')
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '')

export const config = {
  port: int(process.env.PORT, 3000),
  dataDir: DATA_DIR,
  filesDir: path.join(DATA_DIR, 'files'),
  tmpDir: path.join(DATA_DIR, 'tmp'),
  dbFile: path.join(DATA_DIR, 'cloudbox.db'),
  publicUrl: PUBLIC_URL,
  cookieSecure:
    process.env.COOKIE_SECURE === 'true'
      ? true
      : process.env.COOKIE_SECURE === 'false'
        ? false
        : PUBLIC_URL.startsWith('https://'),
  maxFileBytes: int(process.env.MAX_FILE_BYTES, 3 * 1024 * 1024 * 1024),
  userQuotaBytes: int(process.env.USER_QUOTA_BYTES, 10 * 1024 * 1024 * 1024),
  chunkSize: int(process.env.CHUNK_SIZE, 8 * 1024 * 1024),
  sessionTtlMs: int(process.env.SESSION_TTL_DAYS, 30) * 24 * 60 * 60 * 1000,
  sms: {
    driver: (process.env.SMS_DRIVER || 'console').toLowerCase(),
    allowDevOtp: process.env.ALLOW_DEV_OTP === 'true',
    webhookUrl: process.env.SMS_WEBHOOK_URL || '',
    webhookToken: process.env.SMS_WEBHOOK_TOKEN || '',
    tencent: {
      secretId: process.env.TENCENT_SMS_SECRET_ID || '',
      secretKey: process.env.TENCENT_SMS_SECRET_KEY || '',
      sdkAppId: process.env.TENCENT_SMS_SDK_APP_ID || '',
      signName: process.env.TENCENT_SMS_SIGN_NAME || '',
      templateId: process.env.TENCENT_SMS_TEMPLATE_ID || '',
      region: process.env.TENCENT_SMS_REGION || 'ap-guangzhou',
    },
  },
}

export function ensureDirs() {
  for (const dir of [config.dataDir, config.filesDir, config.tmpDir]) {
    fs.mkdirSync(dir, { recursive: true })
  }
}
