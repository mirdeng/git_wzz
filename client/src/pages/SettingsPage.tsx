import { useEffect, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth'
import { Icon } from '../components/Icons'
import { useToast } from '../components/Toast'
import { navigate } from '../router'
import { formatBytes, formatDateTime, percent } from '../utils'

export function SettingsPage() {
  const { user, setUser, refresh, signOut } = useAuth()
  const toast = useToast()

  const [displayName, setDisplayName] = useState('')
  const [savingName, setSavingName] = useState(false)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [savingPassword, setSavingPassword] = useState(false)

  const [bindPhone, setBindPhone] = useState('')
  const [bindCode, setBindCode] = useState('')
  const [countdown, setCountdown] = useState(0)
  const [binding, setBinding] = useState(false)
  const [devCode, setDevCode] = useState('')

  useEffect(() => {
    setDisplayName(user?.displayName ?? '')
  }, [user?.displayName])

  useEffect(() => {
    if (countdown <= 0) return
    const timer = window.setTimeout(() => setCountdown((value) => value - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [countdown])

  if (!user) return null

  const saveName = async () => {
    if (!displayName.trim()) {
      toast.error('昵称不能为空')
      return
    }
    setSavingName(true)
    try {
      const result = await api.updateProfile({ displayName: displayName.trim() })
      setUser(result.user)
      toast.success('昵称已更新')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '保存失败')
    } finally {
      setSavingName(false)
    }
  }

  const savePassword = async (event: React.FormEvent) => {
    event.preventDefault()
    if (newPassword.length < 8) {
      toast.error('新密码至少 8 位')
      return
    }
    if (newPassword !== confirmPassword) {
      toast.error('两次输入的新密码不一致')
      return
    }
    setSavingPassword(true)
    try {
      await api.changePassword({ currentPassword, newPassword })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      toast.success('密码已修改，其他设备已自动退出登录')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '修改失败')
    } finally {
      setSavingPassword(false)
    }
  }

  const sendBindCode = async () => {
    if (!/^1[3-9]\d{9}$/.test(bindPhone.trim())) {
      toast.error('请输入正确的 11 位手机号')
      return
    }
    try {
      const result = await api.sendOtp({ phone: bindPhone.trim(), purpose: 'bind' })
      setCountdown(60)
      if (result.devCode) {
        setDevCode(result.devCode)
        setBindCode(result.devCode)
        toast.success(`测试模式：验证码 ${result.devCode} 已自动填入`)
      } else {
        toast.success('验证码已发送')
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '发送失败')
    }
  }

  const submitBind = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!/^\d{6}$/.test(bindCode.trim())) {
      toast.error('请输入 6 位验证码')
      return
    }
    setBinding(true)
    try {
      const result = await api.bindPhone({ phone: bindPhone.trim(), code: bindCode.trim() })
      setUser(result.user)
      setBindPhone('')
      setBindCode('')
      setDevCode('')
      toast.success('手机号绑定成功，之后可用验证码登录')
      void refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '绑定失败')
    } finally {
      setBinding(false)
    }
  }

  const usagePercent = percent(user.usedBytes, user.quotaBytes)
  const maskedPhone = user.phone ? `${user.phone.slice(0, 3)}****${user.phone.slice(-4)}` : ''

  return (
    <div className="page narrow">
      <header className="page-head">
        <div>
          <h1>账号设置</h1>
          <p className="page-sub">管理登录方式、密码与存储空间</p>
        </div>
      </header>

      <section className="card">
        <div className="card-head">
          <h2>个人资料</h2>
          <p>昵称会显示在你开源的文件上</p>
        </div>
        <div className="profile-row">
          <span className="avatar xl">{user.displayName.slice(0, 1).toUpperCase()}</span>
          <div className="profile-info">
            <div className="field-inline">
              <input
                className="input"
                value={displayName}
                maxLength={24}
                onChange={(event) => setDisplayName(event.target.value)}
              />
              <button
                type="button"
                className="btn primary sm"
                onClick={saveName}
                disabled={savingName || displayName.trim() === user.displayName}
              >
                保存
              </button>
            </div>
            <p className="muted sm">
              {user.email ? (
                <>
                  <Icon name="mail" size={14} /> {user.email}
                </>
              ) : (
                <>
                  <Icon name="phone" size={14} /> 未绑定邮箱，使用手机号登录
                </>
              )}
            </p>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>手机号</h2>
          <p>绑定后可使用「手机号 + 验证码」登录，也可用于扫码登录</p>
        </div>
        {user.phone ? (
          <div className="bound-row">
            <span className="bound-phone">
              <Icon name="check" size={16} /> {maskedPhone} 已绑定
            </span>
            <span className="muted sm">如需更换手机号，请联系管理员在数据库中处理</span>
          </div>
        ) : (
          <form className="inline-form" onSubmit={submitBind}>
            <div className="field-box">
              <Icon name="phone" size={17} />
              <input
                value={bindPhone}
                placeholder="11 位手机号"
                inputMode="numeric"
                maxLength={11}
                onChange={(event) => setBindPhone(event.target.value.replace(/\D/g, ''))}
              />
              <button type="button" className="code-btn" onClick={sendBindCode} disabled={countdown > 0}>
                {countdown > 0 ? `${countdown}s` : '获取验证码'}
              </button>
            </div>
            <div className="field-box">
              <Icon name="shield" size={17} />
              <input
                value={bindCode}
                placeholder="6 位验证码"
                inputMode="numeric"
                maxLength={6}
                onChange={(event) => setBindCode(event.target.value.replace(/\D/g, ''))}
              />
              <button type="submit" className="btn primary sm" disabled={binding}>
                绑定
              </button>
            </div>
            {devCode && <p className="dev-hint">测试模式验证码：{devCode}</p>}
          </form>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h2>修改密码</h2>
          <p>修改后，其他设备上的登录状态会自动失效</p>
        </div>
        <form className="stack-form" onSubmit={savePassword}>
          <label className="field">
            <span>当前密码</span>
            <div className="field-box">
              <Icon name="lock" size={17} />
              <input
                type="password"
                value={currentPassword}
                placeholder={user.hasPassword ? '请输入当前密码' : '当前未设密码，可留空'}
                autoComplete="current-password"
                onChange={(event) => setCurrentPassword(event.target.value)}
              />
            </div>
          </label>
          <label className="field">
            <span>新密码</span>
            <div className="field-box">
              <Icon name="shield" size={17} />
              <input
                type="password"
                value={newPassword}
                placeholder="至少 8 位"
                autoComplete="new-password"
                onChange={(event) => setNewPassword(event.target.value)}
              />
            </div>
          </label>
          <label className="field">
            <span>确认新密码</span>
            <div className="field-box">
              <Icon name="check" size={17} />
              <input
                type="password"
                value={confirmPassword}
                placeholder="再输入一次"
                autoComplete="new-password"
                onChange={(event) => setConfirmPassword(event.target.value)}
              />
            </div>
          </label>
          <button type="submit" className="btn primary" disabled={savingPassword}>
            {savingPassword ? '保存中…' : '更新密码'}
          </button>
        </form>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>存储空间</h2>
          <p>每个账号固定配额，删除文件立即释放</p>
        </div>
        <div className="quota-card flush">
          <div className="quota-top">
            <span>已用 {formatBytes(user.usedBytes)}</span>
            <strong>{formatBytes(user.quotaBytes, 0)}</strong>
          </div>
          <div className="quota-bar">
            <span
              className={`quota-fill ${usagePercent > 85 ? 'is-warn' : ''}`}
              style={{ width: `${usagePercent}%` }}
            />
          </div>
          <p className="quota-hint">账号创建于 {formatDateTime(user.createdAt)}</p>
        </div>
      </section>

      <section className="card danger-card">
        <div className="card-head">
          <h2>退出登录</h2>
          <p>清除当前设备的登录状态</p>
        </div>
        <button
          type="button"
          className="btn danger"
          onClick={async () => {
            await signOut()
            navigate('/login', { replace: true })
          }}
        >
          <Icon name="logout" size={16} />
          退出当前账号
        </button>
      </section>
    </div>
  )
}
