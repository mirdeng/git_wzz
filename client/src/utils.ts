export function formatBytes(bytes: number, digits = 1): string {
  if (!bytes || bytes < 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  const fixed = value >= 100 || unit === 0 ? Math.round(value).toString() : value.toFixed(digits)
  return `${fixed} ${units[unit]}`
}

export function formatDate(ts: number): string {
  const date = new Date(ts)
  const now = Date.now()
  const diff = now - ts
  if (diff < 60_000) return '刚刚'
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86400_000) return `${Math.floor(diff / 3600_000)} 小时前`
  if (diff < 7 * 86400_000) return `${Math.floor(diff / 86400_000)} 天前`
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  if (y === new Date().getFullYear()) return `${m}-${d}`
  return `${y}-${m}-${d}`
}

export function formatDateTime(ts: number): string {
  const date = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export type FileKind = 'image' | 'video' | 'audio' | 'archive' | 'pdf' | 'doc' | 'sheet' | 'code' | 'other'

export function fileKind(mime: string, name: string): FileKind {
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : ''
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf'
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz'].includes(ext)) return 'archive'
  if (['doc', 'docx', 'rtf', 'odt', 'pages'].includes(ext)) return 'doc'
  if (['xls', 'xlsx', 'csv', 'ods', 'numbers'].includes(ext)) return 'sheet'
  if (
    ['js', 'ts', 'tsx', 'jsx', 'py', 'go', 'rs', 'java', 'c', 'cpp', 'h', 'json', 'yml', 'yaml', 'toml', 'sh', 'html', 'css', 'sql'].includes(
      ext,
    )
  )
    return 'code'
  return 'other'
}

export const KIND_LABEL: Record<FileKind, string> = {
  image: '图片',
  video: '视频',
  audio: '音频',
  archive: '压缩包',
  pdf: 'PDF',
  doc: '文档',
  sheet: '表格',
  code: '代码',
  other: '文件',
}

export function extensionOf(name: string): string {
  const parts = name.split('.')
  if (parts.length < 2) return ''
  const ext = parts.pop()!
  return ext.length <= 5 ? ext.toUpperCase() : ''
}

export function copyToClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text)
  return new Promise((resolve, reject) => {
    const input = document.createElement('textarea')
    input.value = text
    input.style.position = 'fixed'
    input.style.opacity = '0'
    document.body.appendChild(input)
    input.select()
    try {
      document.execCommand('copy')
      resolve()
    } catch (error) {
      reject(error)
    } finally {
      document.body.removeChild(input)
    }
  })
}

export function percent(part: number, total: number): number {
  if (!total) return 0
  return Math.min(100, Math.max(0, (part / total) * 100))
}
