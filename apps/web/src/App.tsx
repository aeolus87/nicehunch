import { NavIcon } from './features/NavIcon'
import { SampleReports } from './features/sample-reports/SampleReports'
import { Connections } from './features/Connections'
import { useEffect, useState } from 'react'
import { api, downloadLeads, type Lead, type Search, type Workspace } from './features/api'
import { SearchSheet } from './features/SearchSheet'
import { Evidence, LeadTable } from './features/LeadTable'
import { Reports } from './features/Reports'
import { Assistant } from './features/Assistant'

const pages = [
  ['chat', 'Chat', 'C'],
  ['overview', 'Overview', 'O'],
  ['leads', 'Leads', 'L'],
  ['watchlists', 'Watchlists', 'W'],
  ['reports', 'Reports', 'R'],
  ['connections', 'Connections', 'X'],
  ['billing', 'Usage & Billing', 'U'],
]
const currentPage = () => location.hash.slice(1) || 'chat'

export default function App() {
  const [page, setPage] = useState(currentPage)
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem('briefavane-rail') === 'compact',
  )
  const [sample, setSample] = useState(
    () => localStorage.getItem('briefavane-report-mode') !== 'live',
  )
  const [workspace, setWorkspace] = useState<Workspace>({ searches: [], watchlists: [] })
  const [leads, setLeads] = useState<Lead[]>([])
  const [prompt, setPrompt] = useState('')
  const [result, setResult] = useState<Search | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [focused, setFocused] = useState<Lead | null>(null)
  const [assistant, setAssistant] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [filter, setFilter] = useState('')
  const [status, setStatus] = useState('')
  const [marketFilter, setMarketFilter] = useState('')
  const [contactFilter, setContactFilter] = useState('')
  async function refresh() {
    setWorkspace(await api<Workspace>('workspace'))
    setLeads(await api<Lead[]>('leads'))
  }
  useEffect(() => {
    void refresh().catch((error) => setNotice(error.message))
  }, [])
  useEffect(() => {
    const handle = () => {
      setPage(currentPage())
      setFocused(null)
      setAssistant(false)
      setNotice('')
    }
    window.addEventListener('hashchange', handle)
    return () => window.removeEventListener('hashchange', handle)
  }, [])
  const go = (next: string) => {
    location.hash = next
  }
  const runAction = async (action: () => Promise<void>) => {
    setNotice('')
    try {
      await action()
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Unable to finish that action.')
    }
  }
  async function run(query: string, mode?: 'live' | 'catalog') {
    if (busy) return
    setBusy(true)
    await runAction(async () => {
      const next = await api<Search>('search', 'POST', { prompt: query, mode })
      setResult(next)
      setSelected(new Set(next.rows.map((row) => row.id)))
      setPrompt(query)
      setFocused(null)
      setAssistant(false)
      go('results')
      await refresh()
    })
    setBusy(false)
  }
  const shown = leads.filter(
    (l) =>
      (!filter ||
        (l.name + ' ' + l.market + ' ' + l.notes).toLowerCase().includes(filter.toLowerCase())) &&
      (!status || l.status === status) &&
      (!marketFilter || l.market === marketFilter) &&
      (!contactFilter || (contactFilter === 'email' ? l.email : l.phone)),
  )
  const open = (lead: Lead) => {
    setFocused(lead)
    setAssistant(false)
  }
  const selectedNav = page === 'results' ? 'chat' : page
  const activeRows = page === 'results' ? (result?.rows ?? []) : shown
  return (
    <div className={'shell ' + (collapsed ? 'collapsed' : '')}>
      <nav className="rail" aria-label="Main navigation">
        <div className="brand-row">
          <a href="#chat" className="brand">
            {collapsed ? 'F' : 'Briefavane'}
          </a>
          <button
            className="rail-toggle"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => {
              localStorage.setItem('briefavane-rail', collapsed ? 'wide' : 'compact')
              setCollapsed(!collapsed)
            }}
          >
            {collapsed ? '›' : '‹'}
          </button>
        </div>
        {[pages[1], pages[0], ...pages.slice(2)].map(([id, label]) => (
          <a
            key={id}
            href={'#' + id}
            title={label}
            aria-label={label}
            aria-current={selectedNav === id ? 'page' : undefined}
            className={selectedNav === id ? 'selected' : ''}
          >
            <span aria-hidden="true" className={'nav-mark nav-' + id}>
              <NavIcon id={id} />
            </span>
            {!collapsed && (id === 'chat' && page !== 'chat' ? 'Research' : label)}
          </a>
        ))}
        <button
          className="rail-bottom workspace-switch"
          title="Switch between sample reports and workspace reports"
          onClick={() => {
            localStorage.setItem('briefavane-report-mode', sample ? 'live' : 'sample')
            setSample(!sample)
          }}
        >
          <b>{sample ? 'A' : 'W'}</b>
          {!collapsed && (
            <span>
              {sample ? 'Acme Growth' : 'My workspace'}
              <small>{sample ? 'Sample reports' : 'Workspace reports'} ⌄</small>
            </span>
          )}
        </button>
      </nav>
      <main className={'main ' + (page === 'chat' ? 'chat-page' : '')}>
        {page !== 'chat' && (
          <header
            className={
              'topbar ' + (['overview', 'reports', 'billing'].includes(page) ? 'report-topbar' : '')
            }
          >
            <span>
              Workspace <b>/</b>{' '}
              {page === 'results'
                ? 'Search results'
                : (pages.find((item) => item[0] === page)?.[1] ?? 'Chat')}
            </span>
            {['results', 'leads'].includes(page) && (
              <button
                className="secondary"
                onClick={() => {
                  setAssistant(!assistant)
                  setFocused(null)
                }}
              >
                Ask Briefavane
              </button>
            )}
          </header>
        )}
        {notice && (
          <div className="notice" role="status">
            {notice}
            <button className="quiet" aria-label="Dismiss message" onClick={() => setNotice('')}>
              ×
            </button>
          </div>
        )}
        {page === 'chat' && (
          <SearchSheet
            key={prompt}
            saved={workspace.goal}
            onSaved={(goal) => setWorkspace((w) => ({ ...w, goal }))}
            initial={prompt}
            onSearch={(query, mode) => void run(query, mode)}
            busy={busy}
          />
        )}
        {page === 'results' && (
          <div className="content">
            <div className="page-heading">
              <div>
                <h1>Search results</h1>
                <p>{prompt || 'Run a search to see businesses and their sources.'}</p>
              </div>
              <div className="toolbar">
                <button className="secondary" onClick={() => go('chat')}>
                  Refine search
                </button>
                {result && (
                  <button
                    className="primary"
                    disabled={!selected.size}
                    onClick={() =>
                      void runAction(async () => {
                        await api('leads', 'POST', { ids: [...selected] })
                        await refresh()
                        go('leads')
                      })
                    }
                  >
                    Save {selected.size} leads
                  </button>
                )}
              </div>
            </div>
            {result && (
              <>
                <div className="toolbar result-meta">
                  <span>
                    {result.mode === 'live' ? 'Live directory' : 'Saved catalog'} ·{' '}
                    {result.screened} screened
                  </span>
                  {result.mode === 'live' && (
                    <span>
                      {result.scope} · {result.attempted} website checks attempted /{' '}
                      {result.listedWebsites} listed · {result.unavailable} unavailable ·{' '}
                      {result.cached ? 'Cached check' : 'Checked'}{' '}
                      {new Date(result.checkedAt!).toLocaleTimeString()}
                    </span>
                  )}
                  <strong>{result.rows.length} matches</strong>
                  <span>{result.criteria.market}</span>
                  <span>
                    {result.criteria.contact === 'Any' ? 'Any contact' : result.criteria.contact}
                  </span>
                  <button
                    className="secondary"
                    disabled={!!result.warnings.length}
                    onClick={() =>
                      void runAction(async () => {
                        await api('watchlists', 'POST', { prompt, mode: result.mode })
                        await refresh()
                        go('watchlists')
                      })
                    }
                  >
                    Save as watchlist
                  </button>
                  <button
                    className="quiet"
                    onClick={() =>
                      setSelected(
                        selected.size === result.rows.length
                          ? new Set()
                          : new Set(result.rows.map((row) => row.id)),
                      )
                    }
                  >
                    {selected.size === result.rows.length ? 'Deselect all' : 'Select all'}
                  </button>
                </div>
                {result.warnings.map((w) => (
                  <p className="warning" key={w}>
                    {w}
                  </p>
                ))}
                <div className="panel">
                  <LeadTable
                    rows={result.rows}
                    active={focused?.id}
                    onOpen={open}
                    selected={selected}
                    onSelect={(id) =>
                      setSelected((previous) => {
                        const next = new Set(previous)
                        if (next.has(id)) next.delete(id)
                        else next.add(id)
                        return next
                      })
                    }
                  />
                </div>
                <p className="fineprint">
                  Preview sources include public business pages and{' '}
                  <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
                  . Coverage varies by market.
                </p>
              </>
            )}
          </div>
        )}
        {page === 'leads' && (
          <div className="content">
            <div className="page-heading">
              <div>
                <h1>Leads</h1>
                <p>{leads.length} businesses saved in this workspace.</p>
              </div>
              <button
                className="primary"
                disabled={!shown.length}
                onClick={() => downloadLeads(shown)}
              >
                Export CSV
              </button>
            </div>
            <div className="toolbar filters">
              <input
                aria-label="Search leads"
                placeholder="Search businesses or notes…"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
              <select
                aria-label="Status"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">All statuses</option>
                {['Shortlisted', 'Contacted', 'Replied', 'Opportunity', 'Dismissed'].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <select
                aria-label="Market"
                value={marketFilter}
                onChange={(e) => setMarketFilter(e.target.value)}
              >
                <option value="">All markets</option>
                {[...new Set(leads.map((l) => l.market))].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
              <select
                aria-label="Contact filter"
                value={contactFilter}
                onChange={(e) => setContactFilter(e.target.value)}
              >
                <option value="">Any contact</option>
                <option value="email">Public email</option>
                <option value="phone">Public phone</option>
              </select>
            </div>
            <div className="panel">
              <LeadTable rows={shown} active={focused?.id} onOpen={open} />
            </div>
          </div>
        )}
        {(page === 'overview' || page === 'reports') && (
          <div className="content">
            {sample ? (
              <SampleReports key={page} overview={page === 'overview'} go={go} />
            ) : (
              <Reports
                key={page}
                workspace={workspace}
                leads={leads}
                overview={page === 'overview'}
                onGo={go}
              />
            )}
          </div>
        )}
        {page === 'watchlists' && (
          <div className="content">
            <div className="page-heading">
              <div>
                <h1>Watchlists</h1>
                <p>Keep search criteria and compare results when you refresh.</p>
              </div>
              <button className="primary" onClick={() => go('chat')}>
                New search
              </button>
            </div>
            <div className="panel ledger">
              {workspace.watchlists.length ? (
                workspace.watchlists.map((w) => (
                  <div className="watch-row" key={w.id}>
                    <div>
                      <strong>{w.prompt}</strong>
                      <small>
                        {w.leadIds.length} matches · {w.newCount} new at last run ·{' '}
                        {new Date(w.date).toLocaleDateString()}
                      </small>
                    </div>
                    <div className="toolbar">
                      <button
                        className="secondary"
                        onClick={() => void run(w.prompt, w.mode ?? 'catalog')}
                      >
                        Open results
                      </button>
                      <button
                        className="secondary"
                        onClick={() =>
                          void runAction(async () => {
                            await api('watchlists', 'POST', { watchId: w.id })
                            await refresh()
                            setNotice('Watchlist refreshed against its search source.')
                          })
                        }
                      >
                        Refresh
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <p className="empty">Save a search from Results to start a watchlist.</p>
              )}
            </div>
          </div>
        )}
        {page === 'connections' && (
          <div className="content">
            <Connections />
          </div>
        )}
        {page === 'billing' && (
          <div className="content">
            <Reports
              workspace={workspace}
              leads={leads}
              onGo={go}
              initialTab="Usage & cost"
              embedded
            />
          </div>
        )}
      </main>
      {focused && (
        <Evidence
          key={focused.id}
          lead={focused}
          onClose={() => setFocused(null)}
          onUpdate={
            page === 'leads'
              ? (fields) =>
                  void runAction(async () => {
                    await api('leads/' + encodeURIComponent(focused.id), 'PATCH', fields)
                    setFocused({ ...focused, ...fields })
                    await refresh()
                    setNotice('Lead updated.')
                  })
              : undefined
          }
        />
      )}
      {assistant && <Assistant rows={activeRows} onClose={() => setAssistant(false)} />}
    </div>
  )
}
