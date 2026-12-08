import type { AppConfig, FileItem, User, Visibility } from './types'

export class ApiError extends Error {
  status: number
  code: string

  constructor(message: string, status: number, code = 'ERROR') {
    super(message)
    this.status = status
    this.code = code
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('content-type')) {
    headers.set('content-type', 'application/json')
  }
  const res = await fetch(path, { credentials: 'same-origin', ...init, headers })
  const text = await res.text()
  const data = text ? safeJson(text) : null
  if (!res.ok) {
    const message = (data && (data.error || data.message)) || `请求失败（${res.status}）`
    throw new ApiError(message, res.status, (data && data.code) || 'ERROR')
  }
  return data as T
}

function safeJson(text: string) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) })

export const api = {
  // ---- 认证 ----
  config: () => request<AppConfig>('/api/auth/config'),

  register: (payload: { email: string; password: string; displayName?: string }) =>
    request<{ user: User }>('/api/auth/register', json(payload)),

  login: (payload: { account: string; password: string }) =>
    request<{ user: User }>('/api/auth/login', json(payload)),

  logout: () => request<{ ok: true }>('/api/auth/logout', json({})),

  me: () => request<{ user: User }>('/api/me'),

  updateProfile: (payload: { displayName: string }) =>
    request<{ user: User }>('/api/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    request<{ ok: true }>('/api/auth/change-password', json(payload)),

  sendOtp: (payload: { phone: string; purpose: 'login' | 'bind' }) =>
    request<{ ok: true; devCode?: string; expiresIn: number; message: string; channel: string }>(
      '/api/auth/otp/send',
      json(payload),
    ),

  otpLogin: (payload: { phone: string; code: string }) =>
    request<{ user: User; registered: boolean }>('/api/auth/otp/login', json(payload)),

  bindPhone: (payload: { phone: string; code: string }) =>
    request<{ user: User }>('/api/auth/otp/bind', json(payload)),

  // ---- 扫码登录 ----
  qrStart: () =>
    request<{ id: string; pollToken: string; qrUrl: string; image: string; expiresIn: number }>(
      '/api/auth/qr/start',
      json({}),
    ),

  qrInfo: (id: string) =>
    request<{ status: 'pending' | 'confirmed' | 'consumed' | 'expired'; expiresAt?: number }>(
      `/api/auth/qr/${id}`,
    ),

  qrConfirm: (id: string) => request<{ ok: true }>(`/api/auth/qr/${id}/confirm`, json({})),

  qrPoll: (id: string, token: string) =>
    request<{ status: string; user?: User }>(
      `/api/auth/qr/${id}/status?token=${encodeURIComponent(token)}`,
    ),

  // ---- 文件 ----
  listFiles: () =>
    request<{ files: FileItem[]; usage: { used: number; quota: number } }>('/api/files'),

  initUpload: (payload: {
    name: string
    size: number
    mime: string
    visibility: Visibility
  }) =>
    request<{
      uploadId: string
      chunkSize: number
      totalChunks: number
      size: number
      name: string
      visibility: Visibility
    }>('/api/files/upload/init', json(payload)),

  completeUpload: (uploadId: string) =>
    request<{ file: FileItem; usage: { used: number; quota: number } }>(
      `/api/files/upload/${uploadId}/complete`,
      json({}),
    ),

  cancelUpload: (uploadId: string) =>
    request<{ ok: true }>(`/api/files/upload/${uploadId}`, { method: 'DELETE' }),

  patchFile: (id: string, payload: { name?: string; visibility?: Visibility }) =>
    request<{ file: FileItem }>(`/api/files/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteFile: (id: string) =>
    request<{ ok: true; usage: { used: number; quota: number } }>(`/api/files/${id}`, {
      method: 'DELETE',
    }),

  // ---- 开源区 ----
  publicFiles: (params: { q?: string; page?: number; pageSize?: number } = {}) => {
    const search = new URLSearchParams()
    if (params.q) search.set('q', params.q)
    if (params.page) search.set('page', String(params.page))
    if (params.pageSize) search.set('pageSize', String(params.pageSize))
    const qs = search.toString()
    return request<{ files: FileItem[]; total: number; page: number; pageSize: number }>(
      `/api/public/files${qs ? `?${qs}` : ''}`,
    )
  },

  publicFile: (id: string) => request<{ file: FileItem }>(`/api/public/files/${id}`),
}

/** 分片上传：用 XHR 以便拿到实时进度，并支持随时暂停 */
export function uploadChunk(
  uploadId: string,
  index: number,
  blob: Blob,
  options: { onProgress?: (loaded: number) => void; signal?: AbortSignal } = {},
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', `/api/files/upload/${uploadId}/chunk?index=${index}`)
    xhr.withCredentials = true
    xhr.setRequestHeader('Content-Type', 'application/octet-stream')

    const cleanup = () => {
      options.signal?.removeEventListener('abort', onAbort)
    }
    const onAbort = () => {
      cleanup()
      xhr.abort()
      reject(new ApiError('已暂停', 0, 'ABORTED'))
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) options.onProgress?.(event.loaded)
    }
    xhr.onload = () => {
      cleanup()
      if (xhr.status >= 200 && xhr.status < 300) return resolve()
      let message = `分片上传失败（${xhr.status}）`
      let code = 'CHUNK_FAILED'
      try {
        const data = JSON.parse(xhr.responseText)
        message = data.error || message
        code = data.code || code
      } catch {
        /* ignore */
      }
      reject(new ApiError(message, xhr.status, code))
    }
    xhr.onerror = () => {
      cleanup()
      reject(new ApiError('网络中断，请检查网络后重试', 0, 'NETWORK'))
    }
    xhr.onabort = () => {
      cleanup()
      reject(new ApiError('已暂停', 0, 'ABORTED'))
    }

    if (options.signal) {
      if (options.signal.aborted) return onAbort()
      options.signal.addEventListener('abort', onAbort, { once: true })
    }

    xhr.send(blob)
  })
}
