import { useEffect, useState } from 'react'
import { api } from '../api'
import { FileIcon } from '../components/FileIcon'
import { Icon } from '../components/Icons'
import { useToast } from '../components/Toast'
import { navigate } from '../router'
import type { FileItem } from '../types'
import { copyToClipboard, formatBytes, formatDateTime } from '../utils'

export function SharePage({ id }: { id: string }) {
  const toast = useToast()
  const [file, setFile] = useState<FileItem | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>('loading')

  useEffect(() => {
    let alive = true
    api
      .publicFile(id)
      .then((result) => {
        if (!alive) return
        setFile(result.file)
        setState('ready')
      })
      .catch(() => {
        if (alive) setState('missing')
      })
    return () => {
      alive = false
    }
  }, [id])

  return (
    <div className="share-page">
      <header className="share-top">
        <button type="button" className="logo as-link" onClick={() => navigate('/')}>
          <span className="logo-mark">
            <Icon name="cloud" size={20} />
          </span>
          <span className="logo-text">云匣</span>
        </button>
        <button type="button" className="btn ghost sm" onClick={() => navigate('/explore')}>
          浏览更多开源文件
        </button>
      </header>

      {state === 'loading' && (
        <div className="share-card">
          <div className="spinner" />
        </div>
      )}

      {state === 'missing' && (
        <div className="share-card">
          <div className="empty">
            <div className="empty-art">
              <Icon name="lock" size={36} />
            </div>
            <h3>文件不存在或未公开</h3>
            <p>该文件可能已被设为私密或被删除。</p>
          </div>
        </div>
      )}

      {state === 'ready' && file && (
        <div className="share-card">
          <FileIcon name={file.name} mime={file.mime} size={72} />
          <h1 className="share-name">{file.name}</h1>
          <p className="share-meta">
            {formatBytes(file.size)} · {file.downloads} 次下载 · 上传于 {formatDateTime(file.createdAt)}
          </p>
          <span className="badge badge-public">
            <Icon name="globe" size={12} />
            开源文件 · 任何人可下载
          </span>

          <div className="share-actions">
            <a className="btn primary block" href={`/f/${file.id}`} download={file.name}>
              <Icon name="download" size={17} />
              下载文件
            </a>
            <button
              type="button"
              className="btn ghost block"
              onClick={async () => {
                try {
                  await copyToClipboard(window.location.href)
                  toast.success('链接已复制')
                } catch {
                  toast.error('复制失败，请手动复制地址')
                }
              }}
            >
              <Icon name="link" size={17} />
              复制分享链接
            </button>
          </div>

          <div className="share-owner">
            <span className="avatar">{file.ownerName?.slice(0, 1) || '云'}</span>
            <span>由 {file.ownerName || '匿名用户'} 分享</span>
          </div>
        </div>
      )}
    </div>
  )
}
