import { ClinicRunReport } from './ClinicRunReport'
import { useEffect, useState } from 'react'
import { sydneyBrief, type EmailTemplate, type WatchReview } from '@briefavane/core'
import { api } from './api'
import { Select } from '../components/Controls'
export function MondayWatch({
  templates,
  onRun,
}: {
  templates: EmailTemplate[]
  onRun: () => Promise<void>
}) {
  const [state, setState] = useState<WatchReview | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [running, setRunning] = useState(false),
    [selected, setSelected] = useState('')
  useEffect(() => {
    let live = true
    api<WatchReview>('watchlists/monday')
      .then((r) => {
        if (live) {
          setState(r)
          setSelected(r.schedule?.templateId ?? '')
        }
      })
      .catch(() => {
        if (live) setError('Could not load the Monday watchlist.')
      })
    return () => {
      live = false
    }
  }, [])
  const schedule = state?.schedule,
    templateId = selected || templates[0]?.id || ''
  async function update(path: string, data: object) {
    setBusy(true)
    setError('')
    try {
      setState(await api<WatchReview>(path, 'POST', data))
      if (path.endsWith('/run') || path.endsWith('/retry')) await onRun()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Update failed.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel chart monday-watch">
      <div className="page-heading">
        <div>
          <h2>Sydney clinic outreach</h2>
          <p>{sydneyBrief}.</p>
        </div>
        {schedule && (
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={async () => {
              setRunning(true)
              try {
                await update('watchlists/monday/run', {})
              } finally {
                setRunning(false)
              }
            }}
          >
            {running ? 'Checking clinics…' : 'Run now'}
          </button>
        )}
      </div>
      <details
        className="watch-settings"
        key={schedule ? 'configured' : 'setup'}
        open={schedule ? undefined : true}
      >
        <summary>
          {schedule?.enabled
            ? 'Mondays · 9:00 am Sydney'
            : schedule
              ? 'Paused · Schedule settings'
              : 'Set up Monday schedule'}
        </summary>
        <div className="toolbar">
          <label>
            Draft template{' '}
            <Select
              aria-label="Draft template"
              disabled={busy || !templates.length}
              value={templateId}
              onValueChange={setSelected}
            >
              {templates.length ? (
                templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))
              ) : (
                <option value="">No templates yet</option>
              )}
            </Select>
          </label>
          {!templates.length && <a href="#templates">Create a template</a>}
          <button
            className="primary"
            disabled={
              !state ||
              busy ||
              !templateId ||
              (schedule?.enabled && schedule.templateId === templateId)
            }
            onClick={() => void update('watchlists/monday', { templateId, enabled: true })}
          >
            {schedule?.enabled
              ? 'Save schedule'
              : schedule
                ? 'Resume schedule'
                : 'Automate this search'}
          </button>
          {schedule?.enabled && (
            <button
              className="secondary"
              disabled={busy}
              onClick={() =>
                void update('watchlists/monday', {
                  templateId: schedule.templateId,
                  enabled: false,
                })
              }
            >
              Pause
            </button>
          )}
        </div>
        {schedule?.enabled && (
          <p>
            Next run ·{' '}
            {new Intl.DateTimeFormat('en-AU', {
              timeZone: 'Australia/Sydney',
              dateStyle: 'full',
            }).format(new Date(schedule.nextRun))}
          </p>
        )}
      </details>
      {schedule?.lastResult && (
        <p role="status" className="watch-result">
          {schedule.lastResult}
        </p>
      )}
      {schedule?.breakdown && (
        <ClinicRunReport title="Last discovery run" report={schedule.breakdown} />
      )}
      {schedule?.retryReport && (
        <ClinicRunReport title="Last verification retry" report={schedule.retryReport} />
      )}
      {schedule?.retryQueue && (
        <div className="watch-next">
          {schedule.retryQueue.pending > 0 && (
            <div>
              <p>
                {schedule.retryQueue.pending} awaiting verification ·{' '}
                {schedule.enabled && schedule.retryQueue.due
                  ? 'Next retry from ' + new Date(schedule.retryQueue.due).toLocaleString()
                  : 'Retries paused'}
              </p>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => void update('watchlists/monday/retry', {})}
              >
                Retry pending checks
              </button>
            </div>
          )}
          {schedule.retryQueue.exhausted > 0 && (
            <p>{schedule.retryQueue.exhausted} still unresolved after two retries.</p>
          )}
          {schedule.nextAreas && <p>Next discovery areas · {schedule.nextAreas.join(', ')}</p>}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
