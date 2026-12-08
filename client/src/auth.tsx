import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { api, ApiError } from './api'
import type { AppConfig, User } from './types'

interface AuthValue {
  user: User | null
  config: AppConfig | null
  loading: boolean
  refresh: () => Promise<void>
  setUser: (user: User | null) => void
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      const [cfg, me] = await Promise.allSettled([api.config(), api.me()])
      if (cfg.status === 'fulfilled') setConfig(cfg.value)
      if (me.status === 'fulfilled') {
        setUser(me.value.user)
      } else if (me.reason instanceof ApiError && me.reason.status === 401) {
        setUser(null)
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const signOut = useCallback(async () => {
    try {
      await api.logout()
    } catch {
      /* 忽略登出失败 */
    }
    setUser(null)
  }, [])

  const value = useMemo<AuthValue>(
    () => ({ user, config, loading, refresh, setUser, signOut }),
    [user, config, loading, refresh, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth 必须在 AuthProvider 内使用')
  return ctx
}
