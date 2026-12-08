export interface User {
  id: string
  email: string | null
  phone: string | null
  displayName: string
  quotaBytes: number
  usedBytes: number
  createdAt: number
  /** 是否已设置密码（扫码/验证码注册的账号可能没有） */
  hasPassword?: boolean
}

export type Visibility = 'public' | 'private'

export interface FileItem {
  id: string
  name: string
  size: number
  mime: string
  visibility: Visibility
  downloads: number
  createdAt: number
  updatedAt: number
  ownerId: string
  ownerName?: string
}

export interface AppConfig {
  limits: { maxFileBytes: number; userQuotaBytes: number }
  sms: { driver: string; devOtp: boolean; realSms: boolean }
  qrLogin: boolean
}
