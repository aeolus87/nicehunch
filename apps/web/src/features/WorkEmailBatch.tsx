import { useState } from 'react'
import { Modal } from '../components/Controls'
import { api, downloadLeads, type Lead } from './api'

type BatchReceipt = {
  attempted: number
  remaining: number
  stopped?: string
  outcomes: { id: string; status: string; lead?: Lead }[]
}

export function WorkEmailBatch({
  leads,
  onClose,
  onEnriched,
}: {
  leads: Lead[]
  onClose: () => void
  onEnriched: (rows: Lead[]) => void
}) {
  const [limit, setLimit] = useState(String(leads.length))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState<BatchReceipt>()
  const count = Number(limit)
  async function enrich() {
    setBusy(true)
    setError('')
    try {
      const next = await api<BatchReceipt>('research/work-email/batch', 'POST', {
        leadIds: leads.map((lead) => lead.id),
        maxLookups: count,
      })
      onEnriched(next.outcomes.flatMap((item) => (item.lead ? [item.lead] : [])))
      setReceipt(next)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not run work-email lookup.')
    } finally {
      setBusy(false)
    }
  }

  const verifiedRows =
    receipt?.outcomes.flatMap(({ status, lead }) =>
      status === 'valid' && lead?.email && lead.workEmail ? [lead] : [],
    ) ?? []
  const verified = verifiedRows.length
  const existing = receipt?.outcomes.filter((item) => item.status === 'existing').length ?? 0
  const inconclusive = receipt ? receipt.outcomes.length - verified - existing : 0

  return (
    <Modal
      title="Find work emails"
      subtitle={leads.length + (leads.length === 1 ? ' selected lead' : ' selected leads')}
      closeLabel="Close work-email lookup"
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <div className="lead-profile">
        {receipt ? (
          <>
            <p role="status">
              {verified} verified · {receipt.attempted}{' '}
              {receipt.attempted === 1 ? 'lookup' : 'lookups'} attempted
              {existing > 0 && ' · ' + existing + ' already had an email'}
              {inconclusive > 0 && ' · ' + inconclusive + ' without a verified result'}
              {receipt.remaining > 0 && ' · ' + receipt.remaining + ' not reached'}
            </p>
            {receipt.stopped && <p role="alert">{receipt.stopped}</p>}
            <div className="profile-actions">
              {verified > 0 && (
                <button
                  className="primary"
                  type="button"
                  onClick={() => downloadLeads(verifiedRows)}
                >
                  Export verified leads
                </button>
              )}
              <button className="secondary" type="button" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (!busy) void enrich()
            }}
          >
            <label>
              Maximum Hunter lookups
              <input
                type="number"
                min={1}
                max={leads.length}
                value={limit}
                onChange={(event) => setLimit(event.target.value)}
                required
                disabled={busy}
              />
            </label>
            <p>
              Each lookup may use credits from your Hunter account. Manage Hunter in{' '}
              <a href="#connections">Connections</a>.
            </p>
            {error && <p role="alert">{error}</p>}
            <div className="profile-actions">
              <button
                className="primary"
                disabled={busy || !Number.isInteger(count) || count < 1 || count > leads.length}
              >
                {busy ? 'Looking up work emails…' : 'Run email lookup'}
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  )
}
