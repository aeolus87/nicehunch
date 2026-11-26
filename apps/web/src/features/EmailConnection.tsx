import { useEffect, useState } from 'react'
import { emailProviders, type EmailProvider } from '@briefavane/core'
import { api } from './api'
import { Select } from '../components/Controls'
export function EmailConnection() {
  const [current, setCurrent] = useState<EmailProvider | null>(null),
    [provider, setProvider] = useState<EmailProvider>('Postmark')
  const [sender, setSender] = useState(''),
    [inbound, setInbound] = useState(''),
    [saved, setSaved] = useState(false)
  useEffect(() => {
    api<{ settings?: { sender: string; inbound: string } }>('outreach')
      .then((r) => {
        if (r.settings) {
          setSender(r.settings.sender)
          setInbound(r.settings.inbound)
        }
      })
      .catch(() => setError('Could not load sender settings.'))
  }, [])
  const [key, setKey] = useState(''),
    [busy, setBusy] = useState(true),
    [error, setError] = useState('')
  useEffect(() => {
    let live = true
    api<{ provider: EmailProvider | null }>('email/connection')
      .then((r) => {
        if (live) {
          setCurrent(r.provider)
          if (r.provider) setProvider(r.provider)
        }
      })
      .catch(() => {
        if (live) setError('Could not load email connection.')
      })
      .finally(() => {
        if (live) setBusy(false)
      })
    return () => {
      live = false
    }
  }, [])
  async function update(remove: boolean) {
    setBusy(true)
    setError('')
    try {
      const r = await api<{ provider: EmailProvider | null }>(
        'email/connection',
        remove ? 'DELETE' : 'POST',
        remove ? {} : { provider, key },
      )
      setCurrent(r.provider)
      setKey('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Connection failed.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel chart email-settings">
      <h2>Email provider</h2>
      <p>
        {current
          ? 'Connected to ' + current
          : 'Choose the service this workspace will use for email.'}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void update(false)
        }}
      >
        <label>
          Provider
          <Select
            disabled={busy}
            aria-label="Email provider"
            value={provider}
            onValueChange={(v) => {
              setProvider(v as EmailProvider)
              setKey('')
              setError('')
            }}
          >
            {emailProviders.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </Select>
        </label>
        <label>
          {provider === 'Postmark'
            ? 'Server token'
            : 'API key with sending, receiving and domain access'}
          <input
            type="password"
            autoComplete="off"
            disabled={busy}
            required
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
        </label>
        <button className="primary" disabled={busy || !key.trim()}>
          {busy ? 'Please wait…' : 'Verify and connect'}
        </button>
        {current && (
          <button
            className="secondary"
            type="button"
            disabled={busy}
            onClick={() => void update(true)}
          >
            Disconnect {current}
          </button>
        )}
      </form>
      {current && (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            setError('')
            try {
              await api('outreach/settings', 'POST', { sender, inbound })
              setSaved(true)
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Could not save sender settings.')
            } finally {
              setBusy(false)
            }
          }}
        >
          <label>
            Verified sender
            <input
              required
              type="email"
              value={sender}
              onChange={(e) => {
                setSaved(false)
                setSender(e.target.value)
              }}
            />
          </label>
          <label>
            Provider receiving address
            <input
              required
              type="email"
              value={inbound}
              onChange={(e) => {
                setSaved(false)
                setInbound(e.target.value)
              }}
            />
          </label>
          <small>
            Use a receiving address configured at {current}. Replies are matched through a unique
            address tag.
          </small>
          <button className="secondary" disabled={busy}>
            {saved ? 'Saved' : 'Save sender settings'}
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
