import { Brand } from '../components/Brand'
import { readBrief } from './shared-brief'
import { useEffect, useState, type ReactNode } from 'react'
import { api } from './api'

type Identity = { name: string | null; required: boolean; invite: boolean }
export function AccountGate({ children }: { children: ReactNode }) {
  const [shared, setShared] = useState(() => readBrief(location.search))
  const [identity, setIdentity] = useState<Identity>(),
    [open, setOpen] = useState(location.hash === '#account')
  const [mode, setMode] = useState<'login' | 'register' | 'recover'>('login'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [key, setKey] = useState('')
  useEffect(() => {
    let active = true
    const check = () => {
      api<Identity>('auth/me')
        .then((v) => {
          if (active) setIdentity(v)
        })
        .catch(() => {
          if (active) setError('Could not reach NiceHunch. Reload to try again.')
        })
    }
    const hash = () => setOpen(location.hash === '#account')
    const expired = () => {
      setOpen(true)
      check()
    }
    check()
    window.addEventListener('hashchange', hash)
    window.addEventListener('workspace-signin', expired)
    return () => {
      active = false
      window.removeEventListener('hashchange', hash)
      window.removeEventListener('workspace-signin', expired)
    }
  }, [])
  if (shared)
    return (
      <main className="setup-page">
        <section className="setup-card account-card">
          <Brand />
          <small>Shared search</small>
          <h1>Try this watchlist</h1>
          <p>{shared}</p>
          <button
            className="primary"
            onClick={() => {
              sessionStorage.setItem('briefavane-shared', shared)
              history.replaceState(null, '', location.pathname + '#chat')
              setShared(undefined)
              setOpen(false)
            }}
          >
            Use this brief
          </button>
        </section>
      </main>
    )
  if (!identity) return <main aria-live="polite">{error || 'Opening workspace…'}</main>
  if (!key && !open && (identity.name || !identity.required)) return children
  const exit = () => {
    setOpen(false)
    location.hash = 'chat'
  }
  return (
    <main className="setup-page">
      <section className="setup-card account-card">
        <Brand />
        {key ? (
          <>
            <h1>Save your recovery key</h1>
            <p>
              Keep this key with your username in your password manager. You can use it once to
              reset your password.
            </p>
            <label>
              Recovery key
              <input readOnly value={key} onFocus={(e) => e.target.select()} />
            </label>
            <button
              className="primary"
              onClick={() => {
                setKey('')
                exit()
              }}
            >
              I saved my key
            </button>
          </>
        ) : identity.name ? (
          <>
            <h1>{identity.name}</h1>
            <div className="toolbar">
              <button className="primary" onClick={exit}>
                Open workspace
              </button>
              <button
                className="secondary"
                disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  try {
                    await api('auth/logout', 'POST', {})
                    location.reload()
                  } catch {
                    setError('Sign-out failed. Try again.')
                    setBusy(false)
                  }
                }}
              >
                Sign out
              </button>
            </div>
          </>
        ) : (
          <>
            <h1>
              {mode === 'login'
                ? 'Sign in'
                : mode === 'register'
                  ? 'Create your account'
                  : 'Recover your workspace'}
            </h1>
            <form
              key={mode}
              onSubmit={async (e) => {
                e.preventDefault()
                if (busy) return
                setBusy(true)
                setError('')
                const data = Object.fromEntries(new FormData(e.currentTarget))
                try {
                  const r = await api<{ recovery?: string }>('auth/' + mode, 'POST', data)
                  setIdentity({ ...identity, name: String(data.name) })
                  if (r.recovery) setKey(r.recovery)
                  else exit()
                } catch (e) {
                  setError(e instanceof Error ? e.message : 'Try again.')
                } finally {
                  setBusy(false)
                }
              }}
            >
              <label>
                Username
                <input name="name" autoComplete="username" minLength={3} maxLength={64} required />
              </label>
              {mode === 'recover' && (
                <label>
                  Recovery key
                  <input name="recovery" type="password" required autoComplete="off" />
                </label>
              )}
              <label>
                {mode === 'recover' ? 'New password' : 'Password'}
                <input
                  name="password"
                  type="password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  minLength={12}
                  maxLength={256}
                  required
                />
              </label>
              {mode === 'register' && identity.invite && (
                <label>
                  Launch invite
                  <input name="invite" type="password" required />
                </label>
              )}
              <button className="primary" disabled={busy}>
                {busy
                  ? 'Working…'
                  : mode === 'login'
                    ? 'Sign in'
                    : mode === 'register'
                      ? 'Create account'
                      : 'Reset password'}
              </button>
            </form>
            <div className="toolbar">
              {(['login', 'register', 'recover'] as const)
                .filter((v) => v !== mode)
                .map((v) => (
                  <button
                    key={v}
                    className="quiet"
                    disabled={busy}
                    onClick={() => {
                      setMode(v)
                      setError('')
                    }}
                  >
                    {v === 'login'
                      ? 'Sign in'
                      : v === 'register'
                        ? 'Create account'
                        : 'Use recovery key'}
                  </button>
                ))}
              {!identity.required && (
                <button className="quiet" onClick={exit}>
                  Back to workspace
                </button>
              )}
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </section>
    </main>
  )
}
