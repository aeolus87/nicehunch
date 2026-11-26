import { WatchEditor, isWatchBrief } from './DirectoryWatches'
import { PublicContact } from '../components/Controls'
import { useEffect, useRef, useState } from 'react'
import { api, type Lead } from './api'
type Turn = { prompt: string; message: string; rows: Lead[] }
export function Assistant({
  rows,
  onClose,
  standalone = false,
  onOpenLead,
}: {
  rows: Lead[]
  onClose?: () => void
  onOpenLead?: (lead: Lead) => void
  standalone?: boolean
}) {
  const [watchPrompt, setWatchPrompt] = useState<string | null>(null)
  const [question, setQuestion] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const [busy, setBusy] = useState(false)
  const transcript = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (standalone && turns.length)
      transcript.current?.lastElementChild?.scrollIntoView({ block: 'nearest' })
  }, [standalone, turns.length])
  async function ask(prompt: string) {
    if (busy || !prompt.trim()) return
    if (standalone && isWatchBrief(prompt)) {
      setWatchPrompt(prompt)
      return
    }
    setBusy(true)
    setQuestion('')
    let answer: { message: string; rows: Lead[] }
    try {
      answer = await api('assistant', 'POST', { prompt, ids: rows.slice(0, 100).map((r) => r.id) })
    } catch (error) {
      answer = {
        message: error instanceof Error ? error.message : 'Assistant unavailable.',
        rows: [],
      }
    }
    setTurns((current) => [...current, { prompt, ...answer }])
    setBusy(false)
  }
  const Container = standalone ? 'section' : 'aside'
  return (
    <Container
      className={
        standalone
          ? 'chat-workspace ' + (!turns.length ? 'chat-welcome' : 'chat-populated')
          : 'evidence assistant'
      }
    >
      {watchPrompt !== null && (
        <WatchEditor
          prompt={watchPrompt}
          close={() => setWatchPrompt(null)}
          saved={() => {
            setWatchPrompt(null)
            setQuestion('')
            location.hash = 'watchlists'
          }}
        />
      )}
      <header>
        {standalone && !turns.length && <span className="search-globe" aria-hidden="true" />}
        <div>
          {standalone ? (
            <h1>{turns.length ? 'Chat' : 'Ask NiceHunch'}</h1>
          ) : (
            <h2>Ask NiceHunch</h2>
          )}
          <small>
            {standalone
              ? 'Ask about contacts and source evidence in your shortlist.'
              : 'Contacts and source evidence'}
          </small>
        </div>
        {onClose && (
          <button className="quiet" aria-label="Close assistant" onClick={onClose}>
            ×
          </button>
        )}
      </header>
      <div className="chat-stream" ref={transcript} role="log" aria-label="Conversation">
        {turns.map((turn, i) => (
          <article key={i} className="chat-turn">
            <p className="question">{turn.prompt}</p>
            <p>{turn.message}</p>
            {turn.rows.length > 0 && (
              <ul className="reply-contacts">
                {turn.rows.map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      className="reply-business"
                      onClick={() => onOpenLead?.(row)}
                    >
                      {row.name}
                    </button>
                    <span className="reply-contact">
                      <PublicContact email={row.email} phone={row.phone} />
                    </span>
                    <a
                      className="reply-source"
                      href={row.source}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={'Open source for ' + row.name}
                    >
                      Source ↗
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </article>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void ask(question.trim())
        }}
      >
        <label>
          Ask about your leads
          {standalone ? (
            <textarea
              aria-label="Ask about your leads"
              rows={turns.length ? 1 : 2}
              maxLength={350}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void ask(question.trim())
                }
              }}
              placeholder={turns.length ? 'Ask a follow-up…' : 'Which leads have a public email?'}
            />
          ) : (
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={350}
              placeholder={turns.length ? 'Ask a follow-up…' : 'Which leads have a public email?'}
            />
          )}
        </label>
        <div className="chat-actions">
          {' '}
          {(!standalone || !turns.length) && (
            <div className="toolbar">
              {standalone && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setWatchPrompt(question.trim())}
                >
                  Create watchlist
                </button>
              )}
              <small>
                {Math.min(rows.length, 100)}{' '}
                {standalone ? 'saved businesses in scope' : 'businesses in this view'}
              </small>
              <button
                disabled={busy}
                type="button"
                className="secondary"
                onClick={() => ask('public email')}
              >
                Public email
              </button>
              <button
                disabled={busy}
                type="button"
                className="secondary"
                onClick={() => ask('source evidence')}
              >
                Source evidence
              </button>
            </div>
          )}
          <button className="primary" disabled={busy || !question.trim()}>
            {busy ? 'Checking…' : 'Ask'}
          </button>
        </div>
      </form>
    </Container>
  )
}
