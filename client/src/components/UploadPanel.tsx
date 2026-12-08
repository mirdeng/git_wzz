import { useRef, useState } from 'react'
import type { Visibility } from '../types'
import { formatBytes, percent } from '../utils'
import { Icon } from './Icons'
import type { UploadTask } from '../useUploader'

interface Props {
  tasks: UploadTask[]
  maxFileBytes: number
  onEnqueue: (files: FileList | File[], visibility: Visibility) => void
  onPause: (id: string) => void
  onResume: (id: string) => void
  onRemove: (id: string) => void
  compact?: boolean
}

export function UploadPanel({
  tasks,
  maxFileBytes,
  onEnqueue,
  onPause,
  onResume,
  onRemove,
  compact = false,
}: Props) {
  const [dragging, setDragging] = useState(false)
  const [visibility, setVisibility] = useState<Visibility>('private')
  const inputRef = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)

  const handleFiles = (files: FileList | File[]) => {
    if (files && files.length) onEnqueue(files, visibility)
  }

  return (
    <section className={`upload-panel ${compact ? 'is-compact' : ''}`}>
      <div className="upload-head">
        <div>
          <h2 className="section-title">上传文件</h2>
          <p className="section-sub">
            单文件最大 {formatBytes(maxFileBytes, 0)}，分片上传支持断点续传，不限速
          </p>
        </div>
        <div className="vis-switch" role="radiogroup" aria-label="上传后的可见性">
          <button
            type="button"
            role="radio"
            aria-checked={visibility === 'private'}
            className={visibility === 'private' ? 'active' : ''}
            onClick={() => setVisibility('private')}
          >
            <Icon name="lock" size={15} />
            私密
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={visibility === 'public'}
            className={visibility === 'public' ? 'active' : ''}
            onClick={() => setVisibility('public')}
          >
            <Icon name="globe" size={15} />
            开源
          </button>
        </div>
      </div>

      <div
        className={`dropzone ${dragging ? 'is-dragging' : ''}`}
        onDragEnter={(event) => {
          event.preventDefault()
          dragDepth.current += 1
          setDragging(true)
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={(event) => {
          event.preventDefault()
          dragDepth.current -= 1
          if (dragDepth.current <= 0) {
            dragDepth.current = 0
            setDragging(false)
          }
        }}
        onDrop={(event) => {
          event.preventDefault()
          dragDepth.current = 0
          setDragging(false)
          if (event.dataTransfer?.files?.length) handleFiles(event.dataTransfer.files)
        }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') inputRef.current?.click()
        }}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            if (event.target.files?.length) handleFiles(event.target.files)
            event.target.value = ''
          }}
        />
        <div className="dropzone-icon">
          <Icon name="upload" size={24} />
        </div>
        <div className="dropzone-text">
          <strong>拖拽文件到这里，或点击选择</strong>
          <span>
            即将以
            <em className={visibility === 'public' ? 'em-public' : 'em-private'}>
              {visibility === 'public' ? '开源（任何人可下载）' : '私密（仅自己可见）'}
            </em>
            方式保存
          </span>
        </div>
      </div>

      {tasks.length > 0 && (
        <ul className="task-list">
          {tasks.map((task) => {
            const pct = percent(task.uploaded, task.size)
            const active = task.status === 'uploading'
            return (
              <li key={task.id} className={`task task-${task.status}`}>
                <div className="task-main">
                  <div className="task-name" title={task.name}>
                    <span className="task-file">{task.name}</span>
                    <span className="task-meta">
                      {formatBytes(task.uploaded)} / {formatBytes(task.size)}
                      {active && task.speed > 0 && ` · ${formatBytes(task.speed)}/s`}
                      {task.status === 'paused' && ' · 已暂停'}
                      {task.status === 'done' && ' · 已完成'}
                    </span>
                  </div>
                  <div className="task-actions">
                    {active && (
                      <button type="button" className="icon-btn" title="暂停" onClick={() => onPause(task.id)}>
                        <Icon name="pause" size={16} />
                      </button>
                    )}
                    {(task.status === 'paused' || task.status === 'error') && (
                      <button
                        type="button"
                        className="icon-btn"
                        title="继续上传"
                        onClick={() => onResume(task.id)}
                      >
                        <Icon name="play" size={16} />
                      </button>
                    )}
                    {task.status === 'done' ? (
                      <span className="task-done">
                        <Icon name="check" size={16} />
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="icon-btn danger"
                        title="取消"
                        onClick={() => onRemove(task.id)}
                      >
                        <Icon name="close" size={16} />
                      </button>
                    )}
                  </div>
                </div>
                <div className="progress">
                  <span
                    className={`progress-bar ${task.status === 'error' ? 'is-error' : ''}`}
                    style={{ width: `${task.status === 'done' ? 100 : pct}%` }}
                  />
                </div>
                {task.error && <p className="task-error">{task.error}</p>}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
