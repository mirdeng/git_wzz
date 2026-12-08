import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth'
import { FileTable } from '../components/FileTable'
import { Icon } from '../components/Icons'
import { UploadPanel } from '../components/UploadPanel'
import { useToast } from '../components/Toast'
import type { FileItem } from '../types'
import { useUploader } from '../useUploader'
import { formatBytes, percent } from '../utils'

export function FilesPage() {
  const { user, config, refresh } = useAuth()
  const toast = useToast()
  const [files, setFiles] = useState<FileItem[]>([])
  const [usage, setUsage] = useState({ used: user?.usedBytes ?? 0, quota: user?.quotaBytes ?? 0 })
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  const load = useCallback(async () => {
    try {
      const result = await api.listFiles()
      setFiles(result.files)
      setUsage(result.usage)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '加载文件失败')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    void load()
  }, [load])

  const uploader = useUploader({
    maxFileBytes: config?.limits.maxFileBytes ?? 3 * 1024 ** 3,
    onCompleted: (file) => {
      setFiles((prev) => [file, ...prev])
      setUsage((prev) => ({ ...prev, used: prev.used + file.size }))
      void refresh()
    },
    onRejected: (message) => toast.error(message),
  })

  const usedPercent = percent(usage.used, usage.quota)
  const publicCount = useMemo(
    () => files.filter((file) => file.visibility === 'public').length,
    [files],
  )

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>我的文件</h1>
          <p className="page-sub">
            共 {files.length} 个文件 · {publicCount} 个开源 · 已用 {formatBytes(usage.used)} /{' '}
            {formatBytes(usage.quota, 0)}
          </p>
        </div>
        <div className="page-actions">
          <div className="search-box">
            <Icon name="search" size={17} />
            <input
              value={search}
              placeholder="搜索我的文件"
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <button type="button" className="btn ghost icon-only" title="刷新" onClick={() => void load()}>
            <Icon name="refresh" size={18} />
          </button>
        </div>
      </header>

      <div className="quota-card">
        <div className="quota-top">
          <span>
            <Icon name="server" size={16} /> 空间用量
          </span>
          <strong>
            {formatBytes(usage.used)} <em>/ {formatBytes(usage.quota, 0)}</em>
          </strong>
        </div>
        <div className="quota-bar">
          <span
            className={`quota-fill ${usedPercent > 85 ? 'is-warn' : ''}`}
            style={{ width: `${usedPercent}%` }}
          />
        </div>
        <p className="quota-hint">剩余 {formatBytes(Math.max(0, usage.quota - usage.used))} 可用</p>
      </div>

      <UploadPanel
        tasks={uploader.tasks}
        maxFileBytes={config?.limits.maxFileBytes ?? 3 * 1024 ** 3}
        onEnqueue={uploader.enqueue}
        onPause={uploader.pause}
        onResume={uploader.resume}
        onRemove={uploader.remove}
      />

      {loading ? (
        <div className="skeleton-list">
          {[0, 1, 2].map((index) => (
            <div key={index} className="skeleton-row" />
          ))}
        </div>
      ) : (
        <FileTable
          files={files}
          search={search}
          onChange={(file) => setFiles((prev) => prev.map((item) => (item.id === file.id ? file : item)))}
          onRemove={(id, nextUsage) => {
            setFiles((prev) => prev.filter((item) => item.id !== id))
            if (nextUsage) setUsage(nextUsage)
          }}
        />
      )}
    </div>
  )
}
