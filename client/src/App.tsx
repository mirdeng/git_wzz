import { AuthProvider, useAuth } from './auth'
import { Icon } from './components/Icons'
import { ToastProvider } from './components/Toast'
import { ExplorePage } from './pages/ExplorePage'
import { FilesPage } from './pages/FilesPage'
import { LoginPage } from './pages/LoginPage'
import { QrConfirmPage } from './pages/QrConfirmPage'
import { SettingsPage } from './pages/SettingsPage'
import { SharePage } from './pages/SharePage'
import { navigate, useLocation } from './router'
import { formatBytes, percent } from './utils'

const NAV = [
  { key: 'files', label: '我的文件', path: '/', icon: 'folder' as const },
  { key: 'explore', label: '开源广场', path: '/explore', icon: 'globe' as const },
  { key: 'settings', label: '账号设置', path: '/settings', icon: 'settings' as const },
]

function AppShell({ current, children }: { current: string; children: React.ReactNode }) {
  const { user, signOut } = useAuth()
  if (!user) return null

  const usedPercent = percent(user.usedBytes, user.quotaBytes)
  const usedLabel = usedPercent > 0 && usedPercent < 1 ? '<1%' : `${Math.round(usedPercent)}%`

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="logo">
          <span className="logo-mark">
            <Icon name="cloud" size={20} />
          </span>
          <span className="logo-text">云匣</span>
          <span className="logo-sub">CloudBox</span>
        </div>

        <nav className="side-nav">
          {NAV.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`side-link ${current === item.key ? 'active' : ''}`}
              onClick={() => navigate(item.path)}
            >
              <Icon name={item.icon} size={19} />
              {item.label}
            </button>
          ))}
        </nav>

        <div className="side-quota">
          <div className="side-quota-top">
            <span>空间</span>
            <strong>{usedLabel}</strong>
          </div>
          <div className="quota-bar slim">
            <span
              className={`quota-fill ${usedPercent > 85 ? 'is-warn' : ''}`}
              style={{ width: `${usedPercent}%` }}
            />
          </div>
          <p>
            {formatBytes(user.usedBytes)} / {formatBytes(user.quotaBytes, 0)}
          </p>
        </div>

        <div className="side-user">
          <button type="button" className="user-btn" onClick={() => navigate('/settings')}>
            <span className="avatar">{user.displayName.slice(0, 1).toUpperCase()}</span>
            <span className="user-meta">
              <strong>{user.displayName}</strong>
              <span>{user.email || user.phone}</span>
            </span>
          </button>
          <button
            type="button"
            className="icon-btn"
            title="退出登录"
            onClick={async () => {
              await signOut()
              navigate('/login', { replace: true })
            }}
          >
            <Icon name="logout" size={18} />
          </button>
        </div>
      </aside>

      <main className="main">{children}</main>

      <nav className="mobile-nav">
        {NAV.map((item) => (
          <button
            key={item.key}
            type="button"
            className={current === item.key ? 'active' : ''}
            onClick={() => navigate(item.path)}
          >
            <Icon name={item.icon} size={20} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}

function FullScreenLoader() {
  return (
    <div className="full-loader">
      <div className="logo">
        <span className="logo-mark">
          <Icon name="cloud" size={20} />
        </span>
        <span className="logo-text">云匣</span>
      </div>
      <div className="spinner" />
    </div>
  )
}

function PublicShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="public-shell">
      <header className="public-top">
        <button type="button" className="logo as-link" onClick={() => navigate('/')}>
          <span className="logo-mark">
            <Icon name="cloud" size={20} />
          </span>
          <span className="logo-text">云匣</span>
          <span className="logo-sub">CloudBox</span>
        </button>
        <div className="public-actions">
          <button type="button" className="btn ghost sm" onClick={() => navigate('/explore')}>
            开源广场
          </button>
          <button type="button" className="btn primary sm" onClick={() => navigate('/login')}>
            登录 / 注册
          </button>
        </div>
      </header>
      <main className="public-body">{children}</main>
    </div>
  )
}

function Routes() {
  const location = useLocation()
  const path = location.split('?')[0]
  const { user, loading } = useAuth()

  // 公开页面（无需登录）
  if (path.startsWith('/qr/')) return <QrConfirmPage id={path.slice(4)} />
  if (path.startsWith('/p/')) return <SharePage id={path.slice(3)} />
  if (path === '/login') return <LoginPage />

  if (loading) return <FullScreenLoader />

  if (path === '/explore') {
    if (!user) {
      return (
        <PublicShell>
          <ExplorePage />
        </PublicShell>
      )
    }
    return (
      <AppShell current="explore">
        <ExplorePage />
      </AppShell>
    )
  }

  if (!user) return <LoginPage />

  if (path === '/settings') {
    return (
      <AppShell current="settings">
        <SettingsPage />
      </AppShell>
    )
  }
  return (
    <AppShell current="files">
      <FilesPage />
    </AppShell>
  )
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <Routes />
      </AuthProvider>
    </ToastProvider>
  )
}
