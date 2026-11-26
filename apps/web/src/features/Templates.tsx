import { flushSync } from 'react-dom'
import { useRef, useState } from 'react'
import { personalize, type EmailTemplate } from '@briefavane/core'
import { api, type Lead } from './api'
import { Modal } from '../components/Controls'
import './templates.css'

export function Templates({
  items,
  onSave,
  lead,
}: {
  items: EmailTemplate[]
  onSave: (item: EmailTemplate) => void
  lead?: Lead
}) {
  const [draft, setDraft] = useState<Partial<EmailTemplate> | null>(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const preview = lead ?? { name: 'Example Dental', market: 'Sydney' }
  const [previewing, setPreviewing] = useState(false)
  const subjectRef = useRef<HTMLInputElement>(null)
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const field = useRef<'subject' | 'body'>('body')
  const ready = Boolean(draft?.name?.trim() && draft.subject?.trim() && draft.body?.trim())
  function insert(token: string) {
    const key = field.current
    const target = key === 'subject' ? subjectRef.current : bodyRef.current
    if (!draft || !target) return
    const start = target.selectionStart ?? target.value.length
    const end = target.selectionEnd ?? start
    const next = target.value.slice(0, start) + token + target.value.slice(end)
    if (next.length > target.maxLength) return
    flushSync(() => setDraft({ ...draft, [key]: next }))
    target.focus()
    target.setSelectionRange(start + token.length, start + token.length)
  }
  function edit(item: Partial<EmailTemplate>) {
    setError('')
    setPreviewing(false)
    field.current = 'body'
    setDraft({ ...item })
  }
  return (
    <div className="content">
      <div className="page-heading">
        <div>
          <h1>Templates</h1>
          <p>Reusable emails for your leads.</p>
        </div>
        <button className="primary" onClick={() => edit({})}>
          New template
        </button>
      </div>
      <div className="panel">
        {items.length ? (
          items.map((t) => (
            <div key={t.id} className="watch-row">
              <div>
                <strong>{t.name}</strong>
                <small>{t.subject}</small>
              </div>
              <button className="secondary" onClick={() => edit(t)}>
                Edit template
              </button>
            </div>
          ))
        ) : (
          <p className="empty">Create your first template to use it in a lead’s email draft.</p>
        )}
      </div>
      {draft && (
        <Modal
          title={draft.id ? 'Edit template' : 'New template'}
          closeLabel="Close template"
          onClose={() => {
            if (!busy) setDraft(null)
          }}
        >
          <form
            className="template-composer"
            onSubmit={async (e) => {
              e.preventDefault()
              if (busy || !ready) return
              setBusy(true)
              setError('')
              try {
                onSave(await api<EmailTemplate>('email/templates', 'POST', draft))
                setDraft(null)
              } catch (e) {
                setError(e instanceof Error ? e.message : 'Save failed.')
              } finally {
                setBusy(false)
              }
            }}
          >
            <fieldset disabled={busy}>
              <label className="composer-name">
                Template name
                <input
                  required
                  maxLength={100}
                  placeholder="e.g. Website introduction"
                  value={draft.name ?? ''}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </label>
              <div className="composer-switch" role="group" aria-label="Email view">
                <button
                  type="button"
                  aria-pressed={!previewing}
                  onClick={() => setPreviewing(false)}
                >
                  Compose
                </button>
                <button type="button" aria-pressed={previewing} onClick={() => setPreviewing(true)}>
                  Preview
                </button>
              </div>
              {previewing ? (
                <article className="composer-preview">
                  <div className="composer-recipient">
                    To <strong>{preview.name}</strong>
                  </div>
                  <h3>{personalize(draft.subject || '(No subject)', preview)}</h3>
                  <p>
                    {personalize(draft.body || 'Your message preview will appear here.', preview)}
                  </p>
                </article>
              ) : (
                <div className="composer-paper">
                  <label className="composer-subject">
                    Subject
                    <input
                      ref={subjectRef}
                      required
                      maxLength={200}
                      placeholder="Email subject"
                      value={draft.subject ?? ''}
                      onFocus={() => (field.current = 'subject')}
                      onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
                    />
                  </label>
                  <textarea
                    ref={bodyRef}
                    aria-label="Message"
                    required
                    maxLength={8000}
                    placeholder="Write your message…"
                    value={draft.body ?? ''}
                    onFocus={() => (field.current = 'body')}
                    onChange={(e) => setDraft({ ...draft, body: e.target.value })}
                  />
                  <div className="composer-fields">
                    <span>Insert field</span>
                    {['business', 'market'].map((key) => (
                      <button type="button" key={key} onClick={() => insert('{{' + key + '}}')}>
                        {key === 'business' ? 'Business name' : 'Market'}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </fieldset>
            {error && <p role="alert">{error}</p>}
            <footer>
              <button
                className="quiet"
                type="button"
                disabled={busy}
                onClick={() => setDraft(null)}
              >
                Cancel
              </button>
              <button disabled={busy || !ready} className="primary">
                {busy ? 'Saving…' : 'Save template'}
              </button>
            </footer>
          </form>
        </Modal>
      )}
    </div>
  )
}
