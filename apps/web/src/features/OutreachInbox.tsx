import { useEffect, useState } from 'react'
import type { ReviewDraft, WatchReview } from '@briefavane/core'
import { api, type Lead } from './api'
type Inbox = {
  settings?: { sender: string; inbound: string }
  messages: { lead: string; status: string }[]
  replies: { lead: string; email: string; quote: string; interest: number; event: string }[]
}
export function OutreachInbox({
  visible,
  leads,
  onChange,
}: {
  visible: boolean
  leads: Lead[]
  onChange: () => Promise<void>
}) {
  const [inbox, setInbox] = useState<Inbox>({ messages: [], replies: [] }),
    [drafts, setDrafts] = useState<ReviewDraft[]>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  async function load() {
    const next = await api<Inbox>('outreach')
    setInbox(next)
    if (visible) setDrafts((await api<WatchReview>('watchlists/monday')).drafts)
  }
  useEffect(() => {
    let current = true
    async function poll() {
      try {
        const next = await api<Inbox>('outreach')
        if (current) setInbox(next)
        if (visible) {
          const review = await api<WatchReview>('watchlists/monday')
          if (current) setDrafts(review.drafts)
        }
      } catch {
        if (current && visible) setError('Could not refresh outreach.')
      }
    }
    void poll()
    const t = setInterval(() => void poll(), 30000)
    return () => {
      current = false
      clearInterval(t)
    }
  }, [visible, leads])
  async function action(fn: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await fn()
      await onChange()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed.')
    } finally {
      try {
        await load()
      } catch {
        setError('Could not refresh outreach.')
      }
      setBusy(false)
    }
  }
  const alerts = inbox.replies.filter(
    (r) =>
      r.interest &&
      !inbox.messages.some(
        (m) => m.lead === r.lead && ['Opted out', 'Delivery blocked'].includes(m.status),
      ) &&
      !['Opportunity', 'Dismissed'].includes(leads.find((l) => l.id === r.lead)?.status ?? ''),
  )
  if (!visible)
    return alerts.length ? (
      <a href="#watchlists" className="notice">
        {alerts.length} promising {alerts.length === 1 ? 'reply' : 'replies'} to review
      </a>
    ) : null
  return (
    <section className="panel chart">
      <h2>Outreach review</h2>
      {error && <p role="alert">{error}</p>}
      {inbox.replies.map((r) => {
        const lead = leads.find((l) => l.id === r.lead),
          draft = drafts.find((d) => d.leadId === r.lead)
        return (
          <article key={r.event}>
            <strong>
              {lead?.name ?? r.email} · {r.interest ? 'Potential opportunity' : 'Replied'}
            </strong>
            <blockquote>{r.quote}</blockquote>
            {alerts.includes(r) && (
              <button
                className="secondary"
                disabled={busy}
                onClick={() =>
                  void action(() =>
                    api('leads/' + encodeURIComponent(r.lead), 'PATCH', { status: 'Opportunity' }),
                  )
                }
              >
                Mark opportunity
              </button>
            )}
            {!inbox.messages.some(
              (m) => m.lead === r.lead && ['Opted out', 'Delivery blocked'].includes(m.status),
            ) && (
              <a
                href={
                  'mailto:' +
                  encodeURIComponent(r.email) +
                  '?subject=' +
                  encodeURIComponent('Re: ' + (draft?.subject ?? '')) +
                  '&body=' +
                  encodeURIComponent(
                    'Hi ' +
                      (lead?.name ?? 'there') +
                      ',\n\nThanks for your reply. ' +
                      (/pric|quot/i.test(r.quote)
                        ? 'I’d be happy to put a quote together. Could you share a little more about what you need?'
                        : 'Would you like to arrange a short call to discuss the next steps?'),
                  )
                }
              >
                Prepare follow-up
              </a>
            )}
          </article>
        )
      })}
      {!drafts.length && <p>No drafts waiting for review.</p>}
      {drafts.map((d) => {
        const status = inbox.messages.find((m) => m.lead === d.leadId)?.status
        return (
          <details key={d.leadId}>
            <summary>
              {d.name} · {status ?? (d.reviewed ? 'Reviewed' : 'Ready for review')}
            </summary>
            <small>
              To {d.email}
              {inbox.settings ? ' · From ' + inbox.settings.sender : ''}
            </small>
            <strong>{d.subject}</strong>
            <p className="draft-body">{d.body}</p>
            <a href={d.source} target="_blank" rel="noreferrer">
              Lead source
            </a>{' '}
            <div className="toolbar">
              {status === 'Pending confirmation' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    const messageId = String(
                      new FormData(e.currentTarget).get('messageId') ?? '',
                    ).trim()
                    void action(() =>
                      api('outreach/reconcile', 'POST', { leadId: d.leadId, messageId }),
                    )
                  }}
                >
                  <label>
                    Provider message ID
                    <input name="messageId" required maxLength={100} />
                  </label>
                  <button className="secondary" disabled={busy}>
                    Check delivery
                  </button>
                </form>
              )}
              {!status && (
                <>
                  {!d.reviewed && (
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() =>
                        void action(() => api('watchlists/review', 'POST', { leadId: d.leadId }))
                      }
                    >
                      Mark reviewed
                    </button>
                  )}
                  {inbox.settings ? (
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() =>
                        void action(() => api('outreach/send', 'POST', { leadId: d.leadId }))
                      }
                    >
                      Approve and send
                    </button>
                  ) : (
                    <a href="#connections">Set up sending</a>
                  )}
                </>
              )}
            </div>
          </details>
        )
      })}
    </section>
  )
}
