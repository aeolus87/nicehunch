import { useState } from 'react'
import { api, type Lead } from './api'
export function Assistant({ rows, onClose }: { rows: Lead[]; onClose: () => void }) {
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState<{ message: string; rows: Lead[] } | null>(null)
  const [busy, setBusy] = useState(false)
  async function ask(prompt: string) {
    if (busy) return
    setBusy(true)
    try {
      setAnswer(
        await api<{ message: string; rows: Lead[] }>('assistant', 'POST', {
          prompt,
          ids: rows.slice(0, 100).map((row) => row.id),
        }),
      )
    } catch (error) {
      setAnswer({
        message: error instanceof Error ? error.message : 'Assistant unavailable.',
        rows: [],
      })
    } finally {
      setBusy(false)
    }
  }
  return (
    <aside className="evidence assistant">
      <header>
        <div>
          <h2>Ask Briefavane</h2>
          <small>Contacts and source evidence</small>
        </div>
        <button className="quiet" aria-label="Close assistant" onClick={onClose}>
          ×
        </button>
      </header>
      <p>Scope: {rows.length} businesses in this view.</p>
      <div className="toolbar">
        <button className="secondary" onClick={() => ask('public email')}>
          Public email
        </button>
        <button className="secondary" onClick={() => ask('source evidence')}>
          Source evidence
        </button>
      </div>
      {answer && (
        <>
          <p role="status">{answer.message}</p>
          {answer.rows.map((row) => (
            <section key={row.id} className="answer">
              <strong>{row.name}</strong>
              <p>{row.signal}</p>
              <a href={row.source} target="_blank" rel="noreferrer">
                Source
              </a>
            </section>
          ))}
        </>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (question.trim()) ask(question)
        }}
      >
        <label>
          Ask about your leads
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={350}
            placeholder="Which leads have a public email?"
          />
        </label>
        <button className="primary" disabled={busy || !question.trim()}>
          {busy ? 'Checking…' : 'Ask'}
        </button>
      </form>
    </aside>
  )
}
