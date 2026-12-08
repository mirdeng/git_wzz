import { useEffect, useState } from 'react'
import { api, ApiError } from '../api'
import { useAuth } from '../auth'
import { navigate } from '../router'
import { Icon } from '../components/Icons'
import { QrLogin } from '../components/QrLogin'
import { useToast } from '../components/Toast'
import { formatBytes } from '../utils'

type Tab = 'password' | 'code' | 'qr'

export function LoginPage() {
  const { user, config, setUser } = useAuth()
  const toast = useToast()
  const [tab, setTab] = useState<Tab>('password')
  const [registering, setRegistering] = useState(false)
  const [busy, setBusy] = useState(false)

  // 密码登录
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')

  // 验证码登录
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [countdown, setCountdown] = useState(0)
  const [devCode, setDevCode] = useState('')

  // 注册
  const [regEmail, setRegEmail] = useState('')
  const [regName, setRegName] = useState('')
  const [regPassword, setRegPassword] = useState('')
  const [regConfirm, setRegConfirm] = useState('')

  const goNext = () => {
    const next = new URLSearchParams(window.location.search).get('next')
    navigate(next && next.startsWith('/') ? next : '/')
  }

  useEffect(() => {
    if (user) goNext()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user])

  useEffect(() => {
    if (countdown <= 0) return
    const timer = window.setTimeout(() => setCountdown((value) => value - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [countdown])

  const submitPassword = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!account.trim() || !password) {
      toast.error('请填写账号和密码')
      return
    }
    setBusy(true)
    try {
      const result = await api.login({ account: account.trim(), password })
      setUser(result.user)
      toast.success(`欢迎回来，${result.user.displayName}`)
      goNext()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '登录失败')
    } finally {
      setBusy(false)
    }
  }

  const sendCode = async () => {
    if (!/^1[3-9]\d{9}$/.test(phone.trim())) {
      toast.error('请输入正确的 11 位手机号')
      return
    }
    try {
      const result = await api.sendOtp({ phone: phone.trim(), purpose: 'login' })
      setCountdown(60)
      if (result.devCode) {
        setDevCode(result.devCode)
        setCode(result.devCode)
        toast.success(`测试模式：验证码 ${result.devCode} 已自动填入`)
      } else {
        toast.success('验证码已发送')
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '发送失败')
    }
  }

  const submitCode = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!phone.trim() || !/^\d{6}$/.test(code.trim())) {
      toast.error('请填写手机号和 6 位验证码')
      return
    }
    setBusy(true)
    try {
      const result = await api.otpLogin({ phone: phone.trim(), code: code.trim() })
      setUser(result.user)
      toast.success(result.registered ? '账号已创建，欢迎使用云匣' : '登录成功')
      goNext()
    } catch (error) {
      if (error instanceof ApiError) toast.error(error.message)
      else toast.error('登录失败')
    } finally {
      setBusy(false)
    }
  }

  const submitRegister = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(regEmail.trim())) {
      toast.error('请输入正确的邮箱地址')
      return
    }
    if (regPassword.length < 8) {
      toast.error('密码至少 8 位')
      return
    }
    if (regPassword !== regConfirm) {
      toast.error('两次输入的密码不一致')
      return
    }
    setBusy(true)
    try {
      const result = await api.register({
        email: regEmail.trim(),
        password: regPassword,
        displayName: regName.trim() || undefined,
      })
      setUser(result.user)
      toast.success('注册成功，已为你开通 10GB 空间')
      goNext()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '注册失败')
    } finally {
      setBusy(false)
    }
  }

  const quota = config?.limits.userQuotaBytes ?? 10 * 1024 ** 3
  const maxFile = config?.limits.maxFileBytes ?? 3 * 1024 ** 3

  return (
    <div className="auth-page">
      <aside className="auth-brand">
        <div className="brand-glow" />
        <div className="auth-brand-inner">
          <div className="logo big">
            <span className="logo-mark">
              <Icon name="cloud" size={22} />
            </span>
            <span className="logo-text">云匣</span>
            <span className="logo-sub">CloudBox</span>
          </div>

          <h1 className="auth-headline">
            把文件
            <br />
            放在自己的服务器上
          </h1>
          <p className="auth-lead">
            没有会员、没有限速、没有第三方托管。你的域名、你的磁盘、你的数据。
          </p>

          <ul className="auth-features">
            <li>
              <span className="feat-icon">
                <Icon name="bolt" size={18} />
              </span>
              <div>
                <strong>单文件 {formatBytes(maxFile, 0)}，上传下载不限速</strong>
                <p>分片直传 + 断点续传，跑满你的带宽</p>
              </div>
            </li>
            <li>
              <span className="feat-icon">
                <Icon name="folder" size={18} />
              </span>
              <div>
                <strong>每人 {formatBytes(quota, 0)} 私人空间</strong>
                <p>服务端校验配额，空间用满即止</p>
              </div>
            </li>
            <li>
              <span className="feat-icon">
                <Icon name="globe" size={18} />
              </span>
              <div>
                <strong>开源 / 私密，一键切换</strong>
                <p>开源文件带直链，任何人都能下载</p>
              </div>
            </li>
          </ul>

          <p className="auth-foot">自托管 · 数据不出服务器 · 支持 Docker 部署</p>
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-card">
          <div className="auth-card-head">
            <div className="logo mobile-only">
              <span className="logo-mark">
                <Icon name="cloud" size={20} />
              </span>
              <span className="logo-text">云匣</span>
            </div>
            <h2>{registering ? '创建你的云匣账号' : '登录云匣'}</h2>
            <p>{registering ? '注册即开通 10GB 私有空间' : '登录后管理你的文件与分享'}</p>
          </div>

          {!registering && (
            <div className="auth-tabs">
              <button
                type="button"
                className={tab === 'password' ? 'active' : ''}
                onClick={() => setTab('password')}
              >
                密码登录
              </button>
              <button
                type="button"
                className={tab === 'code' ? 'active' : ''}
                onClick={() => setTab('code')}
              >
                验证码登录
              </button>
              <button type="button" className={tab === 'qr' ? 'active' : ''} onClick={() => setTab('qr')}>
                扫码登录
              </button>
            </div>
          )}

          {registering ? (
            <form className="auth-form" onSubmit={submitRegister}>
              <label className="field">
                <span>邮箱</span>
                <div className="field-box">
                  <Icon name="mail" size={17} />
                  <input
                    type="email"
                    value={regEmail}
                    placeholder="you@example.com"
                    autoComplete="email"
                    onChange={(event) => setRegEmail(event.target.value)}
                  />
                </div>
              </label>
              <label className="field">
                <span>昵称（可选）</span>
                <div className="field-box">
                  <Icon name="user" size={17} />
                  <input
                    value={regName}
                    placeholder="显示给其他用户的名字"
                    maxLength={24}
                    onChange={(event) => setRegName(event.target.value)}
                  />
                </div>
              </label>
              <label className="field">
                <span>密码</span>
                <div className="field-box">
                  <Icon name="lock" size={17} />
                  <input
                    type="password"
                    value={regPassword}
                    placeholder="至少 8 位"
                    autoComplete="new-password"
                    onChange={(event) => setRegPassword(event.target.value)}
                  />
                </div>
              </label>
              <label className="field">
                <span>确认密码</span>
                <div className="field-box">
                  <Icon name="shield" size={17} />
                  <input
                    type="password"
                    value={regConfirm}
                    placeholder="再输入一次"
                    autoComplete="new-password"
                    onChange={(event) => setRegConfirm(event.target.value)}
                  />
                </div>
              </label>
              <button type="submit" className="btn primary block" disabled={busy}>
                {busy ? '创建中…' : '注册并登录'}
              </button>
              <p className="auth-switch">
                已有账号？
                <button type="button" className="link" onClick={() => setRegistering(false)}>
                  返回登录
                </button>
              </p>
            </form>
          ) : tab === 'password' ? (
            <form className="auth-form" onSubmit={submitPassword}>
              <label className="field">
                <span>邮箱或手机号</span>
                <div className="field-box">
                  <Icon name="user" size={17} />
                  <input
                    value={account}
                    placeholder="邮箱 / 手机号"
                    autoComplete="username"
                    onChange={(event) => setAccount(event.target.value)}
                  />
                </div>
              </label>
              <label className="field">
                <span>密码</span>
                <div className="field-box">
                  <Icon name="lock" size={17} />
                  <input
                    type="password"
                    value={password}
                    placeholder="请输入密码"
                    autoComplete="current-password"
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </div>
              </label>
              <button type="submit" className="btn primary block" disabled={busy}>
                {busy ? '登录中…' : '登录'}
              </button>
              <p className="auth-switch">
                还没有账号？
                <button type="button" className="link" onClick={() => setRegistering(true)}>
                  免费注册
                </button>
              </p>
            </form>
          ) : tab === 'code' ? (
            <form className="auth-form" onSubmit={submitCode}>
              <label className="field">
                <span>手机号</span>
                <div className="field-box">
                  <Icon name="phone" size={17} />
                  <input
                    value={phone}
                    placeholder="11 位手机号"
                    inputMode="numeric"
                    maxLength={11}
                    onChange={(event) => setPhone(event.target.value.replace(/\D/g, ''))}
                  />
                </div>
              </label>
              <label className="field">
                <span>验证码</span>
                <div className="field-box">
                  <Icon name="shield" size={17} />
                  <input
                    value={code}
                    placeholder="6 位验证码"
                    inputMode="numeric"
                    maxLength={6}
                    onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
                  />
                  <button
                    type="button"
                    className="code-btn"
                    onClick={sendCode}
                    disabled={countdown > 0}
                  >
                    {countdown > 0 ? `${countdown}s` : '获取验证码'}
                  </button>
                </div>
              </label>
              {devCode && <p className="dev-hint">测试模式验证码：{devCode}</p>}
              <button type="submit" className="btn primary block" disabled={busy}>
                {busy ? '登录中…' : '登录 / 自动注册'}
              </button>
              <p className="auth-switch">
                未注册的手机号验证通过后将自动创建账号
              </p>
            </form>
          ) : (
            <QrLogin />
          )}
        </div>
      </main>
    </div>
  )
}
