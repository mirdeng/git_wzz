import { useState } from 'react'
import { api } from '../api'
import type { FileItem, Visibility } from '../types'
import { copyToClipboard, formatBytes, formatDate } from '../utils'
import { FileIcon } from './FileIcon'
import { Icon } from './Icons'
import { Modal } from './Modal'
import { useToast } from './Toast'

interface Props {
  files: FileItem[]
  onChange: (file: FileItem) => void
  onRemove: (id: string, usage?: { used: number; quota: number }) => void
  search?: string
}

export function FileTable({ files, onChange, onRemove, search = '' }: Props) {
  const toast = useToast()
  const [renaming, setRenaming] = useState<FileItem | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [deleting, setDeleting] = useState<FileItem | null>(null)
  const [busy, setBusy] = useState(false)

  const keyword = search.trim().toLowerCase()
  const visible = keyword ? files.filter((file) => file.name.toLowerCase().includes(keyword)) : files

  const toggleVisibility = async (file: FileItem) => {
    const next: Visibility = file.visibility === 'public' ? 'private' : 'public'
    try {
      const result = await api.patchFile(file.id, { visibility: next })
      onChange(result.file)
      toast.success(next === 'public' ? '已设为开源，任何人都能下载' : '已设为私密，仅自己可见')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '操作失败')
    }
  }

  const submitRename = async () => {
    if (!renaming) return
    const name = renameValue.trim()
    if (!name) return
    setBusy(true)
    try {
      const result = await api.patchFile(renaming.id, { name })
      onChange(result.file)
      setRenaming(null)
      toast.success('已重命名')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '重命名失败')
    } finally {
      setBusy(false)
    }
  }

  const submitDelete = async () => {
    if (!deleting) return
    setBusy(true)
    try {
      const result = await api.deleteFile(deleting.id)
      onRemove(deleting.id, result.usage)
      setDeleting(null)
      toast.success('文件已删除，空间已释放')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '删除失败')
    } finally {
      setBusy(false)
    }
  }

  const copyLink = async (file: FileItem) => {
    const url = `${window.location.origin}/p/${file.id}`
    try {
      await copyToClipboard(url)
      toast.success('公开链接已复制')
    } catch {
      toast.error('复制失败，请手动复制地址栏链接')
    }
  }

  if (!visible.length) {
    return (
      <div className="empty">
        <div className="empty-art">
          <Icon name="folder" size={40} />
        </div>
        <h3>{keyword ? '没有匹配的文件' : '还没有文件'}</h3>
        <p>{keyword ? '换个关键词试试' : '把文件拖到上方区域，或点击选择文件开始上传'}</p>
      </div>
    )
  }

  return (
    <>
      <div className="file-table">
        <div className="file-table-head">
          <span>名称</span>
          <span>大小</span>
          <span>可见性</span>
          <span>上传时间</span>
          <span aria-label="操作" />
        </div>
        {visible.map((file) => (
          <div className="file-row" key={file.id}>
            <div className="file-name-cell">
              <FileIcon name={file.name} mime={file.mime} />
              <div className="file-name-text">
                <span className="file-name" title={file.name}>
                  {file.name}
                </span>
                <span className="file-sub">
                  {file.downloads > 0 ? `${file.downloads} 次下载` : '暂无下载'}
                  <span className="file-sub-dot"> · </span>
                  <span className="file-sub-time">{formatDate(file.createdAt)}</span>
                </span>
              </div>
            </div>
            <div className="file-cell" data-label="大小">
              {formatBytes(file.size)}
            </div>
            <div className="file-cell" data-label="可见性">
              <button
                type="button"
                className={`badge ${file.visibility === 'public' ? 'badge-public' : 'badge-private'}`}
                onClick={() => toggleVisibility(file)}
                title="点击切换开源 / 私密"
              >
                <Icon name={file.visibility === 'public' ? 'globe' : 'lock'} size={13} />
                {file.visibility === 'public' ? '开源' : '私密'}
              </button>
            </div>
            <div className="file-cell muted" data-label="上传时间">
              {formatDate(file.createdAt)}
            </div>
            <div className="file-actions">
              {file.visibility === 'public' && (
                <button type="button" className="icon-btn" title="复制公开链接" onClick={() => copyLink(file)}>
                  <Icon name="link" size={17} />
                </button>
              )}
              <a
                className="icon-btn"
                title="下载"
                href={`/api/files/${file.id}/download`}
                download={file.name}
              >
                <Icon name="download" size={17} />
              </a>
              <button
                type="button"
                className="icon-btn"
                title="重命名"
                onClick={() => {
                  setRenaming(file)
                  setRenameValue(file.name)
                }}
              >
                <Icon name="edit" size={17} />
              </button>
              <button
                type="button"
                className="icon-btn danger"
                title="删除"
                onClick={() => setDeleting(file)}
              >
                <Icon name="trash" size={17} />
              </button>
            </div>
          </div>
        ))}
      </div>

      <Modal
        open={!!renaming}
        title="重命名文件"
        onClose={() => setRenaming(null)}
        footer={
          <>
            <button type="button" className="btn ghost" onClick={() => setRenaming(null)}>
              取消
            </button>
            <button type="button" className="btn primary" onClick={submitRename} disabled={busy}>
              保存
            </button>
          </>
        }
      >
        <input
          className="input"
          value={renameValue}
          autoFocus
          onChange={(event) => setRenameValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void submitRename()
          }}
        />
      </Modal>

      <Modal
        open={!!deleting}
        title="删除文件"
        description={deleting ? `「${deleting.name}」将被永久删除，无法恢复。` : undefined}
        onClose={() => setDeleting(null)}
        footer={
          <>
            <button type="button" className="btn ghost" onClick={() => setDeleting(null)}>
              取消
            </button>
            <button type="button" className="btn danger" onClick={submitDelete} disabled={busy}>
              确认删除
            </button>
          </>
        }
      />
    </>
  )
}
