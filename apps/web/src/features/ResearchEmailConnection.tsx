import { useEffect, useState } from 'react'
import { api } from './api'

type Lookup = {
  status: 'valid' | 'not_found' | 'accept_all' | 'unconfirmed'
  email?: string
  name: string
  domain: string
}

const path = 'research/email-connection'

export function ResearchEmailConnection() {
  const [connected, setConnected] = useState(false)
  const [key, setKey] = useState('')
  const [name, setName] = useState('')
  const [domain, setDomain] = useState('')
  const [busy, setBusy] = useState<'load' | 'connect' | 'lookup' | 'disconnect' | null>('load')
  const [error, setError] = useState('')
  const [result, setResult] = useState<Lookup | null>(null)

  useEffect(() => {
    let active = true
    api<{ provider: 'Hunter' | null }>(path)
      .then((data) => {
        if (active) setConnected(!!data.provider)
      })
      .catch(() => {
        if (active) setError('Could not load the Hunter connection.')
      })
      .finally(() => {
        if (active) setBusy(null)
      })
    return () => {
      active = false
    }
  }, [])

  async function update(remove: boolean) {
    setBusy(remove ? 'disconnect' : 'connect')
    setError('')
    try {
      const connection = await api<{ provider: 'Hunter' | null }>(
        path,
        remove ? 'DELETE' : 'POST',
        remove ? {} : { key: key.trim() },
      )
      setConnected(!!connection.provider)
      setKey('')
      setResult(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Hunter connection failed.')
    } finally {
      setBusy(null)
    }
  }

  async function find() {
    setBusy('lookup')
    setError('')
    setResult(null)
    try {
      setResult(await api<Lookup>('research/work-email', 'POST', { name, domain, maxLookups: 1 }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not complete the lookup.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="panel chart email-settings" aria-label="Work email lookup">
      <h2>Work email lookup</h2>
      {busy === 'load' ? (
        <p role="status">Checking Hunter connection…</p>
      ) : connected ? (
        <>
          <p>Hunter is connected.</p>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void find()
            }}
          >
            <label>
              Full name
              <input
                required
                value={name}
                maxLength={120}
                disabled={!!busy}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label>
              Employer domain
              <input
                required
                value={domain}
                maxLength={253}
                disabled={!!busy}
                autoCapitalize="none"
                spellCheck={false}
                onChange={(event) => setDomain(event.target.value)}
              />
            </label>
            <small>This lookup can use your Hunter credits.</small>
            <button className="primary" disabled={!!busy || !name.trim() || !domain.trim()}>
              {busy === 'lookup' ? 'Finding email…' : 'Find work email'}
            </button>
            <button
              className="secondary"
              type="button"
              disabled={!!busy}
              onClick={() => void update(true)}
            >
              {busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect Hunter'}
            </button>
          </form>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void update(false)
          }}
        >
          <label>
            Hunter API key
            <input
              type="password"
              autoComplete="off"
              required
              maxLength={256}
              disabled={!!busy}
              value={key}
              onChange={(event) => setKey(event.target.value)}
            />
          </label>
          <button className="primary" disabled={!!busy || !key.trim()}>
            {busy === 'connect' ? 'Connecting…' : 'Connect Hunter'}
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {result && (
        <p role="status">
          {result.status === 'valid' && result.email
            ? 'Hunter verified ' + result.email + ' for ' + result.name + '.'
            : result.status === 'accept_all'
              ? result.domain + ' accepts all addresses. Hunter could not confirm this mailbox.'
              : result.status === 'not_found'
                ? 'Hunter found no address for ' + result.name + ' at ' + result.domain + '.'
                : 'Hunter could not confirm a matching work email for ' + result.name + '.'}
        </p>
      )}
    </section>
  )
}
