import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { FileIcon } from '../components/FileIcon'
import { Icon } from '../components/Icons'
import { useToast } from '../components/Toast'
import { navigate } from '../router'
import type { FileItem } from '../types'
import { formatBytes, formatDate } from '../utils'

export function ExplorePage() {
  const toast = useToast()
  const [files, setFiles] = useState<FileItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(
    async (nextPage: number, keyword: string, append: boolean) => {
      setLoading(true)
      try {
        const result = await api.publicFiles({ page: nextPage, pageSize: 24, q: keyword })
        setFiles((prev) => (append ? [...prev, ...result.files] : result.files))
        setTotal(result.total)
        setPage(nextPage)
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '加载失败')
      } finally {
        setLoading(false)
      }
    },
    [toast],
  )

  useEffect(() => {
    void load(1, '', false)
  }, [load])

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault()
    setQuery(search.trim())
    void load(1, search.trim(), false)
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>开源文件</h1>
          <p className="page-sub">所有选择「开源」的文件，任何人都可以直接下载 · 共 {total} 个</p>
        </div>
        <form className="search-box" onSubmit={submitSearch}>
          <Icon name="search" size={17} />
          <input
            value={search}
            placeholder="搜索文件名称"
            onChange={(event) => setSearch(event.target.value)}
          />
          {search && (
            <button
              type="button"
              className="search-clear"
              onClick={() => {
                setSearch('')
                if (query) {
                  setQuery('')
                  void load(1, '', false)
                }
              }}
            >
              <Icon name="close" size={14} />
            </button>
          )}
        </form>
      </header>

      <div className="explore-grid">
        {files.map((file) => (
          <article key={file.id} className="file-card">
            <div className="file-card-top">
              <FileIcon name={file.name} mime={file.mime} size={46} />
              <span className="badge badge-public">
                <Icon name="globe" size={12} />
                开源
              </span>
            </div>
            <h3 className="file-card-name" title={file.name} onClick={() => navigate(`/p/${file.id}`)}>
              {file.name}
            </h3>
            <p className="file-card-meta">
              {formatBytes(file.size)} · {formatDate(file.createdAt)} · {file.downloads} 次下载
            </p>
            <div className="file-card-foot">
              <span className="owner">
                <span className="avatar sm">{(file.ownerName || '云').slice(0, 1)}</span>
                {file.ownerName || '匿名用户'}
              </span>
              <a className="btn soft sm" href={`/f/${file.id}`} download={file.name}>
                <Icon name="download" size={15} />
                下载
              </a>
            </div>
          </article>
        ))}
      </div>

      {!loading && !files.length && (
        <div className="empty">
          <div className="empty-art">
            <Icon name="globe" size={40} />
          </div>
          <h3>{query ? '没有找到相关文件' : '还没有人公开文件'}</h3>
          <p>{query ? '换个关键词试试' : '上传文件时选择「开源」，就会出现在这里'}</p>
        </div>
      )}

      {loading && (
        <div className="skeleton-grid">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="skeleton-card" />
          ))}
        </div>
      )}

      {!loading && files.length < total && (
        <div className="load-more">
          <button type="button" className="btn ghost" onClick={() => void load(page + 1, query, true)}>
            加载更多
          </button>
        </div>
      )}
    </div>
  )
}
