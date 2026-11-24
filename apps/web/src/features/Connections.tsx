import { useEffect, useState } from 'react'
import { api } from './api'
export function Connections() {
  const [grants, setGrants] = useState<{ client: string; created: string }[]>([])
  const [token, setToken] = useState<{ client: string; value: string } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const refresh = async () => setGrants(await api<typeof grants>('connections'))
  useEffect(() => {
    void refresh().catch(() => setError('Could not load connections.'))
  }, [])
  async function change(client: string, revoke: boolean) {
    setBusy(true)
    setError('')
    try {
      if (revoke) {
        await api('connections/' + client, 'DELETE', {})
        setToken(null)
      } else {
        const created = await api<{ token: string }>('connections', 'POST', { client })
        setToken({ client, value: created.token })
      }
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Connection update failed.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>MCP Connections</h1>
          <p>Give a compatible MCP client temporary access to saved leads and source evidence.</p>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="report-grid">
        {['Claude', 'Codex'].map((client) => (
          <section className="panel chart" key={client}>
            <h2>{client}</h2>
            <p>Read saved leads and evidence · seven-day access</p>
            <button className="primary" disabled={busy} onClick={() => void change(client, false)}>
              {grants.some((g) => g.client === client) ? 'Rotate key' : 'Create key'}
            </button>{' '}
            {grants.some((g) => g.client === client) && (
              <button
                className="secondary"
                disabled={busy}
                onClick={() => void change(client, true)}
              >
                Revoke access
              </button>
            )}
          </section>
        ))}
      </div>
      {token && (
        <section className="panel chart">
          <h2>{token.client} connection details</h2>
          <p>
            Supply this URL and bearer key in a client that supports custom authorization. The key
            is shown once.
          </p>
          <label>
            URL <input readOnly value={location.origin + '/mcp'} />
          </label>{' '}
          <label>
            Bearer key <input readOnly type="password" value={token.value} />
          </label>{' '}
          <button
            className="secondary"
            onClick={() =>
              void navigator.clipboard
                .writeText(token.value)
                .then(() => setError('Key copied.'))
                .catch(() => setError('Could not copy key.'))
            }
          >
            Copy key
          </button>
        </section>
      )}
    </>
  )
}
