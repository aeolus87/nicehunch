import { WorkspaceSetup } from './WorkspaceSetup'
import type { Goal } from '@briefavane/core'
import { useState } from 'react'
export function SearchSheet({
  saved,
  onSaved,
  initial,
  onSearch,
  busy,
}: {
  saved?: Goal
  onSaved: (g?: Goal) => void
  initial: string
  onSearch: (prompt: string, mode?: 'live' | 'catalog') => void
  busy: boolean
}) {
  const [mode, setMode] = useState('auto')
  const [prompt, setPrompt] = useState(initial)
  const [market, setMarket] = useState('')
  const [industry, setIndustry] = useState('')
  const [setup, setSetup] = useState(false)
  const [setupBrief, setSetupBrief] = useState('')
  if (setup)
    return (
      <WorkspaceSetup
        saved={saved}
        initial={setupBrief}
        onSaved={onSaved}
        onClose={() => setSetup(false)}
        onSearch={onSearch}
        busy={busy}
      />
    )
  return (
    <section className="search-home">
      <div className="search-center">
        <span className="search-globe" aria-hidden="true" />
        <h1>Find your next leads</h1>
        <form
          className="search-sheet"
          onSubmit={(event) => {
            event.preventDefault()
            const query = [industry, prompt.trim(), market && 'in ' + market]
              .filter(Boolean)
              .join(' ')
            if (
              mode === 'auto' &&
              !industry &&
              (/sponsor|grant|donat|tender|funding|bid on/i.test(query) ||
                !/dent(al|ist)|caf[eé]|restaurant|hairdresser|hotel|\bpubs?\b/i.test(query))
            ) {
              setSetupBrief(query)
              setSetup(true)
              return
            }
            if (prompt.trim() || (industry && market))
              onSearch(query, mode === 'auto' ? undefined : mode === 'live' ? 'live' : 'catalog')
          }}
        >
          <textarea
            id="criteria"
            aria-label="Search criteria"
            rows={2}
            maxLength={560}
            placeholder="Describe the companies you’re looking for…"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
          <div className="sheet-footer">
            <select aria-label="Market" value={market} onChange={(e) => setMarket(e.target.value)}>
              <option value="">Market</option>
              <option>Manchester</option>
              <option>Sydney</option>
              <option>Manila</option>
            </select>
            <select
              aria-label="Industry"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
            >
              <option value="">Industry</option>
              {['Dental clinics', 'Cafés', 'Restaurants', 'Hairdressers', 'Hotels', 'Pubs'].map(
                (value) => (
                  <option key={value}>{value}</option>
                ),
              )}
            </select>
            <select
              aria-label="Search source"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="auto">Auto source</option>
              <option value="live">Live · Sydney dental email</option>
              <option value="catalog">Saved catalog</option>
            </select>
            <button
              type="submit"
              className="primary"
              disabled={busy || (!prompt.trim() && !(industry && market))}
            >
              {busy ? 'Searching…' : 'Search leads'}
            </button>
          </div>
        </form>
        <button
          className="quiet setup-entry"
          onClick={() => {
            setSetupBrief(saved ? '' : prompt)
            setSetup(true)
          }}
        >
          {saved ? 'Workspace goal · ' + saved.kind : 'Set up workspace'}
        </button>
      </div>
    </section>
  )
}
