import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, uploadChunk } from './api'
import type { FileItem, Visibility } from './types'

export type UploadStatus = 'queued' | 'uploading' | 'paused' | 'done' | 'error'

export interface UploadTask {
  id: string
  file: File
  name: string
  size: number
  visibility: Visibility
  status: UploadStatus
  uploaded: number
  speed: number
  error?: string
  uploadId?: string
  chunkSize?: number
  totalChunks?: number
  doneChunks: number[]
  createdAt: number
}

interface Options {
  maxFileBytes: number
  onCompleted: (file: FileItem) => void
  onRejected: (message: string) => void
}

const MAX_ACTIVE_TASKS = 2
const CHUNK_CONCURRENCY = 3
const RETRIES = 3

let seq = 0

export function useUploader({ maxFileBytes, onCompleted, onRejected }: Options) {
  const [tasks, setTasks] = useState<UploadTask[]>([])
  const tasksRef = useRef<Map<string, UploadTask>>(new Map())
  const controllers = useRef<Map<string, AbortController>>(new Map())
  const active = useRef<Set<string>>(new Set())
  const lastSample = useRef<Map<string, { time: number; bytes: number; speed: number }>>(new Map())
  const pumps = useRef(false)

  const commit = useCallback(() => {
    setTasks(Array.from(tasksRef.current.values()))
  }, [])

  const patch = useCallback(
    (id: string, changes: Partial<UploadTask>) => {
      const task = tasksRef.current.get(id)
      if (!task) return
      Object.assign(task, changes)
      commit()
    },
    [commit],
  )

  const chunkLength = useCallback((task: UploadTask, index: number) => {
    const chunkSize = task.chunkSize || 1
    const isLast = index === (task.totalChunks || 1) - 1
    return isLast ? task.size - chunkSize * ((task.totalChunks || 1) - 1) : chunkSize
  }, [])

  const runTask = useCallback(
    async (id: string) => {
      const task = tasksRef.current.get(id)
      if (!task) return
      active.current.add(id)

      const controller = new AbortController()
      controllers.current.set(id, controller)
      patch(id, { status: 'uploading', error: undefined, uploaded: task.doneChunks.reduce((sum, i) => sum + chunkLength(task, i), 0) })

      const inflight = new Map<number, number>()
      const done = new Set(task.doneChunks)
      let lastPaint = 0

      const paint = (force = false) => {
        const nowTime = performance.now()
        if (!force && nowTime - lastPaint < 140) return
        lastPaint = nowTime
        const doneBytes = Array.from(done).reduce((sum, i) => sum + chunkLength(task, i), 0)
        const inflightBytes = Array.from(inflight.values()).reduce((a, b) => a + b, 0)
        const uploaded = doneBytes + inflightBytes

        const sample = lastSample.current.get(id) || { time: nowTime, bytes: uploaded, speed: 0 }
        const dt = (nowTime - sample.time) / 1000
        let speed = sample.speed
        if (dt >= 0.5) {
          const instant = Math.max(0, (uploaded - sample.bytes) / dt)
          speed = sample.speed ? sample.speed * 0.6 + instant * 0.4 : instant
          lastSample.current.set(id, { time: nowTime, bytes: uploaded, speed })
        }
        patch(id, { uploaded: Math.min(uploaded, task.size), speed, doneChunks: Array.from(done) })
      }

      try {
        let { uploadId, chunkSize, totalChunks } = task
        if (!uploadId || !chunkSize || !totalChunks) {
          const init = await api.initUpload({
            name: task.name,
            size: task.size,
            mime: task.file.type || 'application/octet-stream',
            visibility: task.visibility,
          })
          uploadId = init.uploadId
          chunkSize = init.chunkSize
          totalChunks = init.totalChunks
          patch(id, { uploadId, chunkSize, totalChunks })
        }

        const queue: number[] = []
        for (let i = 0; i < totalChunks; i += 1) {
          if (!done.has(i)) queue.push(i)
        }

        const uploadOne = async (index: number) => {
          const start = index * chunkSize!
          const end = Math.min(task.size, start + chunkSize!)
          const blob = task.file.slice(start, end, task.file.type || 'application/octet-stream')
          let lastError: unknown = null
          for (let attempt = 0; attempt < RETRIES; attempt += 1) {
            if (controller.signal.aborted) throw new ApiError('已暂停', 0, 'ABORTED')
            try {
              await uploadChunk(uploadId!, index, blob, {
                signal: controller.signal,
                onProgress: (loaded) => {
                  inflight.set(index, loaded)
                  paint()
                },
              })
              inflight.delete(index)
              done.add(index)
              paint(true)
              return
            } catch (error) {
              if (controller.signal.aborted || (error instanceof ApiError && error.code === 'ABORTED')) {
                throw new ApiError('已暂停', 0, 'ABORTED')
              }
              lastError = error
              await new Promise((resolve) => setTimeout(resolve, 700 * (attempt + 1)))
            }
          }
          throw lastError instanceof Error ? lastError : new Error('分片上传失败')
        }

        const workerCount = Math.min(CHUNK_CONCURRENCY, Math.max(1, queue.length))
        const workers = Array.from({ length: workerCount }, async () => {
          for (;;) {
            const next = queue.shift()
            if (next === undefined || controller.signal.aborted) return
            await uploadOne(next)
          }
        })
        await Promise.all(workers)

        if (controller.signal.aborted) {
          patch(id, { status: 'paused', doneChunks: Array.from(done), speed: 0 })
          return
        }

        const result = await api.completeUpload(uploadId!)
        patch(id, {
          status: 'done',
          uploaded: task.size,
          speed: 0,
          doneChunks: Array.from(done),
        })
        onCompleted(result.file)
        window.setTimeout(() => {
          tasksRef.current.delete(id)
          commit()
        }, 4000)
      } catch (error) {
        if (controller.signal.aborted || (error instanceof ApiError && error.code === 'ABORTED')) {
          patch(id, { status: 'paused', doneChunks: Array.from(done), speed: 0 })
          return
        }
        const message = error instanceof Error ? error.message : '上传失败'
        patch(id, { status: 'error', error: message, speed: 0, doneChunks: Array.from(done) })
        onRejected(`${task.name}：${message}`)
      } finally {
        controllers.current.delete(id)
        active.current.delete(id)
        lastSample.current.delete(id)
        pumpRef.current()
      }
    },
    [chunkLength, commit, onCompleted, onRejected, patch],
  )

  const pumpRef = useRef<() => void>(() => {})

  const pump = useCallback(() => {
    if (pumps.current) return
    pumps.current = true
    try {
      const pending = Array.from(tasksRef.current.values()).filter((task) => task.status === 'queued')
      for (const task of pending) {
        if (active.current.size >= MAX_ACTIVE_TASKS) break
        if (active.current.has(task.id)) continue
        void runTask(task.id)
      }
    } finally {
      pumps.current = false
    }
  }, [runTask])

  useEffect(() => {
    pumpRef.current = pump
  }, [pump])

  const enqueue = useCallback(
    (files: FileList | File[], visibility: Visibility) => {
      const list = Array.from(files)
      const rejected: string[] = []
      const accepted: UploadTask[] = []

      for (const file of list) {
        if (file.size <= 0) {
          rejected.push(`${file.name}：空文件无法上传`)
          continue
        }
        if (file.size > maxFileBytes) {
          rejected.push(`${file.name}：超出单文件 ${(maxFileBytes / 1024 ** 3).toFixed(0)}GB 限制`)
          continue
        }
        seq += 1
        accepted.push({
          id: `t${Date.now()}_${seq}`,
          file,
          name: file.name,
          size: file.size,
          visibility,
          status: 'queued',
          uploaded: 0,
          speed: 0,
          doneChunks: [],
          createdAt: Date.now(),
        })
      }

      for (const task of accepted) tasksRef.current.set(task.id, task)
      commit()
      if (rejected.length) onRejected(rejected.join('；'))
      if (accepted.length) window.setTimeout(pump, 0)
    },
    [commit, maxFileBytes, onRejected, pump],
  )

  const pause = useCallback((id: string) => {
    controllers.current.get(id)?.abort()
  }, [])

  const resume = useCallback(
    (id: string) => {
      const task = tasksRef.current.get(id)
      if (!task || task.status === 'uploading' || task.status === 'done') return
      patch(id, { status: 'queued', error: undefined })
      window.setTimeout(pump, 0)
    },
    [patch, pump],
  )

  const remove = useCallback(
    async (id: string) => {
      controllers.current.get(id)?.abort()
      const task = tasksRef.current.get(id)
      if (task?.uploadId) {
        try {
          await api.cancelUpload(task.uploadId)
        } catch {
          /* 清理失败不影响界面 */
        }
      }
      tasksRef.current.delete(id)
      commit()
    },
    [commit],
  )

  useEffect(() => {
    return () => {
      for (const controller of controllers.current.values()) controller.abort()
    }
  }, [])

  return { tasks, enqueue, pause, resume, remove }
}
