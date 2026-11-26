import { clinicCriteria, clinicTargetBrief } from '@briefavane/core'
import { WatchEditor, isWatchBrief } from './DirectoryWatches'
import { Select } from '../components/Controls'
import { WorkspaceSetup } from './WorkspaceSetup'
import type { Goal } from '@briefavane/core'
import { useRef, useState } from 'react'
import type { Lead, Run } from './api'
import { NavIcon } from './NavIcon'
import './research.css'
export function SearchSheet({
  saved,
  runs,
  leads,
  onSaved,
  initial,
  onSearch,
  onTarget,
  hasTarget,
  onOpenLead,
  busy,
}: {
  hasTarget?: boolean
  onTarget: (target: number, brief: string) => void
  onOpenLead: (lead: Lead) => void
  runs: Run[]
  leads: Lead[]
  saved?: Goal
  onSaved: (g?: Goal) => void
  initial: string
  onSearch: (prompt: string, mode?: 'live' | 'catalog' | 'website-sales' | 'web' | 'fresh') => void
  busy: boolean
}) {
  const [mode, setMode] = useState<
    'target' | 'auto' | 'live' | 'catalog' | 'website-sales' | 'web' | 'fresh'
  >('auto')
  const freshBrief =
    'Find new Sydney dental clinics without a standalone website, with a public email or phone.'
  const [target, setTarget] = useState('20')
  const targetBrief = clinicTargetBrief
  const fixedMarket = mode === 'target' || mode === 'fresh'
  const input = useRef<HTMLTextAreaElement>(null)
  const [prompt, setPrompt] = useState(initial)
  const [market, setMarket] = useState('')
  const [industry, setIndustry] = useState('')
  const [setup, setSetup] = useState(false)
  const [setupBrief, setSetupBrief] = useState('')
  const [watchPrompt, setWatchPrompt] = useState<string | null>(() =>
    sessionStorage.getItem('briefavane-shared'),
  )
  const editor = watchPrompt !== null && (
    <WatchEditor
      prompt={watchPrompt}
      close={() => {
        sessionStorage.removeItem('briefavane-shared')
        setWatchPrompt(null)
      }}
      saved={() => {
        sessionStorage.removeItem('briefavane-shared')
        setWatchPrompt(null)
        location.hash = 'watchlists'
      }}
    />
  )
  if (setup)
    return (
      <>
        {editor}
        <WorkspaceSetup
          onWatch={setWatchPrompt}
          saved={saved}
          initial={setupBrief}
          onSaved={onSaved}
          onClose={() => setSetup(false)}
          onSearch={onSearch}
          busy={busy}
        />
      </>
    )
  return (
    <section className="search-home">
      {editor}
      <div className="search-center">
        <header className="research-heading">
          <h1>Find your next leads</h1>{' '}
          <button
            className="quiet setup-entry"
            onClick={() => {
              setSetupBrief(saved ? '' : prompt)
              setSetup(true)
            }}
          >
            {saved ? 'Workspace goal · ' + saved.kind : 'Set up workspace'}
          </button>
        </header>
        <div className="research-launch">
          <form
            className="search-sheet"
            onSubmit={(event) => {
              event.preventDefault()
              if (mode === 'target') {
                onTarget(Number(target), prompt || targetBrief)
                return
              }
              const query =
                mode === 'fresh'
                  ? freshBrief
                  : mode === 'website-sales' && !prompt.trim()
                    ? 'Website sales for Sydney dental clinics with a public phone and email'
                    : [industry, prompt.trim(), market && 'in ' + market].filter(Boolean).join(' ')
              const targetOnly = /^find me (\d{1,3})[.!]?$/i.exec(query.trim())
              const specific = /^(?:find(?: me)?|show me) (\d{1,3})\b/i.exec(query.trim())
              if (mode === 'auto' && clinicCriteria(query) && !isWatchBrief(query)) {
                onTarget(specific ? Number(specific[1]) : 20, query)
                return
              }
              if (mode === 'auto' && targetOnly) {
                setPrompt(targetBrief)
                setMode('target')
                setTarget(String(Math.min(100, Math.max(1, Number(targetOnly[1])))))
                return
              }
              if (mode === 'auto' && isWatchBrief(query)) {
                setWatchPrompt(query)
                return
              }
              if (query) onSearch(query, mode === 'auto' ? undefined : mode)
            }}
          >
            <label htmlFor="criteria">Research brief</label>
            <textarea
              ref={input}
              id="criteria"
              aria-label="Search criteria"
              rows={2}
              maxLength={560}
              placeholder="Describe the companies you’re looking for…"
              readOnly={mode === 'fresh'}
              value={mode === 'fresh' ? freshBrief : prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
            <div className="sheet-footer">
              {mode === 'target' && (
                <label>
                  Target{' '}
                  <input
                    aria-label="Lead target"
                    type="number"
                    min="1"
                    max="100"
                    required
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                    style={{ width: '4.5rem' }}
                  />
                </label>
              )}
              <Select
                disabled={fixedMarket}
                aria-label="Market"
                value={fixedMarket ? 'Sydney' : market}
                onValueChange={(value) => setMarket(value)}
              >
                <option value="">Market</option>
                <option>Manchester</option>
                <option>Sydney</option>
                <option>Manila</option>
              </Select>
              <Select
                disabled={fixedMarket}
                aria-label="Industry"
                value={fixedMarket ? 'Dental clinics' : industry}
                onValueChange={(value) => setIndustry(value)}
              >
                <option value="">Industry</option>
                {['Dental clinics', 'Cafés', 'Restaurants', 'Hairdressers', 'Hotels', 'Pubs'].map(
                  (value) => (
                    <option key={value}>{value}</option>
                  ),
                )}
              </Select>
              <Select
                aria-label="Search source"
                value={mode}
                onValueChange={(value) => {
                  setMode(value as typeof mode)
                  if (value === 'target' && !prompt.trim()) setPrompt(targetBrief)
                }}
              >
                <option value="auto">Auto source</option>
                <option value="live">Live · Sydney dental email</option>
                <option value="target">Contactable clinics · Sydney</option>
                <option value="fresh">Fresh Sydney website-sales batch</option>
                <option value="website-sales">Reviewed Sydney website-sales batch</option>
                <option value="web">Internet research</option>
                <option value="catalog">Saved catalog</option>
              </Select>
              <button
                type="submit"
                className="primary"
                disabled={
                  busy ||
                  (mode !== 'target' &&
                    mode !== 'fresh' &&
                    mode !== 'website-sales' &&
                    !prompt.trim() &&
                    !(industry && market))
                }
              >
                {busy
                  ? 'Searching…'
                  : mode === 'target'
                    ? 'Find me ' + target
                    : mode === 'fresh'
                      ? 'Find and save new leads'
                      : 'Search leads'}
              </button>
            </div>
          </form>
          <aside className="research-presets">
            <h2>Start from a brief</h2>
            {hasTarget && (
              <a className="text-link" href="#target">
                Open last target search
              </a>
            )}
            {(
              [
                ['target', 'Find me 20', 'Sydney · public email or phone', targetBrief],
                [
                  'web',
                  'Business emails',
                  'Bristol bakeries · published on their websites',
                  'Find 3 bakeries in Bristol, England with a website-confirmed email and phone',
                ],
                [
                  'web',
                  'Social discovery',
                  'Bookshops · public Bluesky profiles',
                  'Find 5 bookshops on Bluesky',
                ],
                [
                  'web',
                  'Hiring signals',
                  'Hacker News · published email',
                  'Find 5 Hacker News hiring posts mentioning Python with a public email',
                ],
                [
                  'web',
                  'Open tenders',
                  'New York City · buyer contacts',
                  'Find 5 open NYC tenders with a public email or phone',
                ],
                [
                  'web',
                  'Buyer requests',
                  'Remote freelance projects · past 30 days',
                  'Find me 5 remote freelance development projects',
                ],
                ['fresh', 'Website sales', 'Sydney · email or phone', freshBrief],
                [
                  'live',
                  'Implant clinics',
                  'Sydney · service evidence',
                  'Find 10 Sydney dental clinics that offer implants with a public email',
                ],
                [
                  'catalog',
                  'Local businesses',
                  'Manchester · catalog search',
                  'Cafés in Manchester',
                ],
              ] as const
            ).map(([source, title, detail, query]) => (
              <button
                type="button"
                disabled={busy}
                key={title}
                onClick={() => {
                  setMode(source)
                  setMarket('')
                  setIndustry('')
                  setPrompt(query)
                  input.current?.focus()
                }}
              >
                <span>
                  <strong>{title}</strong>
                  <small>{detail}</small>
                </span>
                <span aria-hidden="true">↗</span>
              </button>
            ))}
          </aside>
        </div>
        <div className="research-ledgers">
          <section>
            <header>
              <h2>Recent research</h2>
              <a href="#reports">Reports ↗</a>
            </header>
            {runs.length === 0 ? (
              <p>Your completed searches will appear here.</p>
            ) : (
              <ol>
                {runs.slice(0, 5).map((run) => (
                  <li key={run.id}>
                    <span className="ledger-mark">
                      <NavIcon id="chat" />
                    </span>
                    <div>
                      <strong>{run.prompt}</strong>
                      <small>
                        {new Date(run.date).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}{' '}
                        · {run.screened} screened
                      </small>
                    </div>
                    <span className="ledger-count">{run.matched} matched</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
          <section>
            <header>
              <h2>Shortlist</h2>
              <a href="#leads">View all {leads.length} ↗</a>
            </header>
            {leads.length === 0 ? (
              <p>Save leads from a search to start your shortlist.</p>
            ) : (
              <ol>
                {leads.slice(0, 5).map((l) => (
                  <li
                    key={l.id}
                    className="lead-row"
                    onClick={(e) => {
                      if (!(e.target as HTMLElement).closest('button')) {
                        e.currentTarget.querySelector('button')?.focus()
                        onOpenLead(l)
                      }
                    }}
                  >
                    <span className="biz-initial">{l.name.slice(0, 1)}</span>
                    <div>
                      <button className="text-link" onClick={() => onOpenLead(l)}>
                        {l.name}
                      </button>
                      <small>
                        {l.market} ·{' '}
                        {[l.phone && 'Phone', l.email && 'Email'].filter(Boolean).join(' + ') ||
                          l.kind}
                      </small>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </section>
  )
}
