import { useEffect, useState } from 'react'
import { api, type Lead } from './api'
import { LeadTable } from './LeadTable'

export type TargetRun = {
  id: string
  prompt?: string
  target: number
  cursor: number
  area?: string
  done: boolean
  inspected: number
  rows: Lead[]
  reviews: { name: string; presence: string; source: string; evidence?: string[] }[]
  warnings: string[]
}
export function TargetResults({
  initial,
  onOpen,
  onSave,
}: {
  initial: TargetRun | null
  onOpen: (lead: Lead) => void
  onSave: (ids: string[]) => Promise<void>
}) {
  const [run, setRun] = useState(initial)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    let active = true
    async function advance() {
      let current = initial ?? (await api<TargetRun | null>('targets/current'))
      if (!current) throw Error('Start a target search from Research.')
      while (active) {
        setRun(current)
        if (current.done) return
        current = await api<TargetRun>('targets/' + current.id + '/step', 'POST', {
          cursor: current.cursor,
        })
      }
    }
    void advance().catch((e) => {
      if (active) setError(e instanceof Error ? e.message : 'Search interrupted.')
    })
    return () => {
      active = false
    }
  }, [initial, retry])
  return (
    <section className="content target-results">
      <header className="page-heading">
        <div>
          <h1 aria-live="polite">
            {run ? run.rows.length + ' of ' + run.target + ' leads found' : 'Loading search…'}
          </h1>
          <p>
            {run?.prompt ??
              (run && 'Sydney dental clinics · No standalone site found · Public email or phone')}
          </p>
        </div>
        <a className="secondary" href="#chat">
          Back to research
        </a>
      </header>
      {run && (
        <>
          <p role="status">
            {run.done
              ? run.rows.length === run.target
                ? 'Target reached.'
                : 'Finished the available search areas.'
              : error
                ? 'Search paused.'
                : 'Checking ' + run.area + '…'}{' '}
            · {run.inspected} listings checked
          </p>
          <details className="check-summary">
            <summary>View evidence · {run.reviews.length} candidate listings</summary>
            {run.reviews.length === 0 && (
              <p>No candidate listings identified in the checks completed so far.</p>
            )}
            {run.reviews.map((r) => (
              <p key={r.source}>
                <a href={r.source} target="_blank" rel="noreferrer">
                  {r.name}
                </a>{' '}
                · {r.presence}{' '}
                {r.evidence
                  ?.filter((url) => url !== r.source)
                  .map((url) => (
                    <a key={url} href={url} target="_blank" rel="noreferrer">
                      {' '}
                      {new URL(url).hostname.replace(/^www\./, '')}{' '}
                    </a>
                  ))}
              </p>
            ))}
            {run.warnings.map((w, i) => (
              <p key={i}>{w}</p>
            ))}
          </details>
          {run.warnings.length > 0 && (
            <p>Some listings were unavailable. See coverage in View evidence.</p>
          )}
          {run.rows.length > 0 && (
            <>
              <LeadTable rows={run.rows} onOpen={onOpen} />
              <button
                className="primary"
                disabled={saving || !run.done}
                onClick={async () => {
                  setSaving(true)
                  try {
                    await onSave(run.rows.map((l) => l.id))
                  } catch (e) {
                    setError(e instanceof Error ? e.message : 'Could not save leads.')
                  } finally {
                    setSaving(false)
                  }
                }}
              >
                Save {run.rows.length} to Leads
              </button>
            </>
          )}
        </>
      )}
      {error && (
        <p role="alert">
          {error}{' '}
          <button
            onClick={() => {
              setError('')
              setRetry((n) => n + 1)
            }}
          >
            Retry
          </button>
        </p>
      )}
    </section>
  )
}
