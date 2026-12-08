import { useEffect, useState } from 'react'
import { api, ApiError } from '../api'
import { useAuth } from '../auth'
import { Icon } from '../components/Icons'
import { useToast } from '../components/Toast'
import { navigate } from '../router'

export function QrConfirmPage({ id }: { id: string }) {
  const { user, loading } = useAuth()
  const toast = useToast()
  const [status, setStatus] = useState<'pending' | 'confirmed' | 'consumed' | 'expired'>('pending')
  const [checking, setChecking] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    let alive = true
    api
      .qrInfo(id)
      .then((info) => {
        if (alive) setStatus(info.status === 'confirmed' ? 'confirmed' : info.status)
      })
      .catch(() => {
        if (alive) setStatus('expired')
      })
      .finally(() => {
        if (alive) setChecking(false)
      })
    return () => {
      alive = false
    }
  }, [id])

  const confirm = async () => {
    setSubmitting(true)
    try {
      await api.qrConfirm(id)
      setStatus('confirmed')
    } catch (error) {
      if (error instanceof ApiError) toast.error(error.message)
      else toast.error('确认失败')
    } finally {
      setSubmitting(false)
    }
  }

  if (checking || loading) {
    return (
      <div className="qr-page">
        <div className="qr-page-card">
          <div className="spinner" />
          <p className="muted">正在检查二维码状态…</p>
        </div>
      </div>
    )
  }

  if (status === 'expired' || status === 'consumed') {
    return (
      <div className="qr-page">
        <div className="qr-page-card">
          <span className="qr-page-icon warn">
            <Icon name="clock" size={26} />
          </span>
          <h2>二维码已失效</h2>
          <p className="muted">请在电脑上刷新二维码后重新扫描。</p>
        </div>
      </div>
    )
  }

  if (!user) {
    return (
      <div className="qr-page">
        <div className="qr-page-card">
          <span className="qr-page-icon">
            <Icon name="qr" size={26} />
          </span>
          <h2>扫码登录确认</h2>
          <p className="muted">你正在授权一台电脑登录云匣。请先在本机登录你的账号。</p>
          <button
            type="button"
            className="btn primary block"
            onClick={() => navigate(`/login?next=${encodeURIComponent(`/qr/${id}`)}`)}
          >
            去登录
          </button>
          <p className="fine-print">登录后返回此页即可确认</p>
        </div>
      </div>
    )
  }

  if (status === 'confirmed') {
    return (
      <div className="qr-page">
        <div className="qr-page-card">
          <span className="qr-page-icon success">
            <Icon name="check" size={26} />
          </span>
          <h2>已确认登录</h2>
          <p className="muted">电脑端已经登录成功，可以直接开始使用云匣了。</p>
        </div>
      </div>
    )
  }

  return (
    <div className="qr-page">
      <div className="qr-page-card">
        <span className="qr-page-icon">
          <Icon name="shield" size={26} />
        </span>
        <h2>确认登录</h2>
        <p className="muted">电脑端将以此账号登录：</p>
        <div className="qr-account">
          <span className="avatar">{user.displayName.slice(0, 1).toUpperCase()}</span>
          <div>
            <strong>{user.displayName}</strong>
            <span className="muted sm">{user.email || user.phone}</span>
          </div>
        </div>
        <button type="button" className="btn primary block" onClick={confirm} disabled={submitting}>
          {submitting ? '确认中…' : '确认登录'}
        </button>
        <p className="fine-print">如果你不是本人操作，请直接关闭此页面</p>
      </div>
    </div>
  )
}
