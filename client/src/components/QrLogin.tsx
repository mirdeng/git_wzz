import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../api'
import { useAuth } from '../auth'
import { navigate } from '../router'
import { Icon } from './Icons'

type Phase = 'loading' | 'ready' | 'confirmed' | 'expired' | 'error'

export function QrLogin() {
  const { setUser } = useAuth()
  const [phase, setPhase] = useState<Phase>('loading')
  const [image, setImage] = useState('')
  const [seconds, setSeconds] = useState(0)
  const [message, setMessage] = useState('')
  const stateRef = useRef<{ id: string; token: string } | null>(null)
  const timers = useRef<number[]>([])

  const clearTimers = () => {
    timers.current.forEach((id) => window.clearInterval(id))
    timers.current = []
  }

  const start = useCallback(async () => {
    clearTimers()
    setPhase('loading')
    setMessage('')
    try {
      const data = await api.qrStart()
      stateRef.current = { id: data.id, token: data.pollToken }
      setImage(data.image)
      setSeconds(data.expiresIn)
      setPhase('ready')

      const countdown = window.setInterval(() => {
        setSeconds((prev) => {
          if (prev <= 1) {
            window.clearInterval(countdown)
            setPhase((current) => (current === 'ready' ? 'expired' : current))
            return 0
          }
          return prev - 1
        })
      }, 1000)
      timers.current.push(countdown)

      const poll = window.setInterval(async () => {
        const current = stateRef.current
        if (!current) return
        try {
          const result = await api.qrPoll(current.id, current.token)
          if (result.status === 'confirmed' && result.user) {
            clearTimers()
            setPhase('confirmed')
            setUser(result.user)
            window.setTimeout(() => navigate('/'), 600)
          } else if (result.status === 'expired') {
            window.clearInterval(poll)
            setPhase('expired')
          }
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) {
            window.clearInterval(poll)
            setPhase('expired')
          }
        }
      }, 2000)
      timers.current.push(poll)
    } catch (error) {
      setPhase('error')
      setMessage(error instanceof Error ? error.message : '二维码生成失败')
    }
  }, [setUser])

  useEffect(() => {
    void start()
    return clearTimers
  }, [start])

  return (
    <div className="qr-login">
      <div className="qr-frame">
        {phase === 'loading' && <div className="qr-placeholder">生成中…</div>}
        {image && phase !== 'expired' && phase !== 'error' && (
          <img src={image} alt="扫码登录二维码" className={phase === 'confirmed' ? 'is-done' : ''} />
        )}
        {phase === 'confirmed' && (
          <div className="qr-mask">
            <Icon name="check" size={28} />
            <span>登录成功</span>
          </div>
        )}
        {phase === 'expired' && (
          <div className="qr-mask" onMouseDown={(event) => event.stopPropagation()}>
            <p>二维码已过期</p>
            <button type="button" className="btn primary sm" onClick={() => void start()}>
              <Icon name="refresh" size={15} />
              刷新二维码
            </button>
          </div>
        )}
        {phase === 'error' && (
          <div className="qr-mask">
            <p>{message}</p>
            <button type="button" className="btn primary sm" onClick={() => void start()}>
              重试
            </button>
          </div>
        )}
      </div>
      <p className="qr-hint">
        用手机扫描二维码 → 在手机上确认登录
        {phase === 'ready' && seconds > 0 && <span className="qr-count">{seconds}s</span>}
      </p>
      <p className="qr-sub">手机端需已登录；未登录会先引导登录，再回来确认</p>
    </div>
  )
}
