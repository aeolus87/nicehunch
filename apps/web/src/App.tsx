import { WorkEmailBatch } from './features/WorkEmailBatch'
import { TargetResults, type TargetRun } from './features/TargetResults'
import { OutreachInbox } from './features/OutreachInbox'
import { DirectoryWatches } from './features/DirectoryWatches'
import { MondayWatch } from './features/MondayWatch'
import { Templates } from './features/Templates'
import { Select } from './components/Controls'
import { Sidebar, pages } from './components/Sidebar'
import { SampleReports } from './features/sample-reports/SampleReports'
import { Connections } from './features/Connections'
import { useEffect, useState } from 'react'
import {
  api,
  downloadLeads,
  personProfileUrl,
  type Lead,
  type Search,
  type Workspace,
} from './features/api'
import { SearchSheet } from './features/SearchSheet'
import { Evidence, LeadTable } from './features/LeadTable'
import { Reports } from './features/Reports'
import { Assistant } from './features/Assistant'

const currentPage = () => location.hash.slice(1) || 'chat'

export default function App() {
  const [page, setPage] = useState(currentPage)
  const [menuOpen, setMenuOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem('briefavane-rail') === 'compact',
  )
  const [sample, setSample] = useState(
    () => localStorage.getItem('briefavane-report-mode') !== 'live',
  )
  const [workspace, setWorkspace] = useState<Workspace>({ searches: [], watchlists: [] })
  const [leads, setLeads] = useState<Lead[]>([])
  const [targetRun, setTargetRun] = useState<TargetRun | null>(null)
  const [prompt, setPrompt] = useState('')
  const [result, setResult] = useState<Search | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [focused, setFocused] = useState<Lead | null>(null)
  const [emailBatch, setEmailBatch] = useState<Lead[] | null>(null)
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
      setMenuOpen(false)
      setFocused(null)
      setEmailBatch(null)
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
  async function run(
    query: string,
    mode?: 'live' | 'catalog' | 'website-sales' | 'web' | 'fresh',
    companySource?: 'hunter',
  ) {
    if (busy) return
    setBusy(true)
    await runAction(async () => {
      const next =
        mode === 'fresh'
          ? await api<Search>('website-sales/batch', 'POST', {})
          : await api<Search>('search', 'POST', { prompt: query, mode, companySource })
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
        [l.name, l.kind, l.market, l.notes, l.tender?.title, l.professionalProfile?.employerDomain]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(filter.toLowerCase())) &&
      (!status || l.status === status) &&
      (!marketFilter || l.market === marketFilter) &&
      (!contactFilter ||
        (contactFilter === 'profile'
          ? !!personProfileUrl(l)
          : contactFilter === 'both'
            ? l.email && l.phone
            : contactFilter === 'verified-email'
              ? l.email && l.workEmail
              : contactFilter === 'email'
                ? l.email && !l.workEmail
                : l.phone)),
  )
  const open = (lead: Lead) => {
    setNotice('')
    setFocused(leads.find((l) => l.id === lead.id) ?? lead)
    setAssistant(false)
  }
  const eligibleForEmail =
    result?.rows.filter((row) => selected.has(row.id) && row.employerDomain && !row.email) ?? []
  const emailCandidates = result?.emailCandidates ?? []
  const unverifiedCandidates = emailCandidates.filter((row) => !row.email)
  const verifiedCandidates = emailCandidates.filter((row) => row.email && row.workEmail)
  function applyWorkEmails(updated: Lead[]) {
    const byId = new Map(updated.map((row) => [row.id, row]))
    const apply = (row: Lead) => {
      const contact = byId.get(row.id)
      if (!contact || contact.name !== row.name || contact.employerDomain !== row.employerDomain)
        return row
      return { ...row, email: contact.email, workEmail: contact.workEmail }
    }
    setFocused((row) => (row ? apply(row) : null))
    setLeads((rows) => rows.map(apply))
    setResult(
      (previous) =>
        previous && {
          ...previous,
          rows: previous.rows.map(apply),
          emailCandidates: previous.emailCandidates?.map(apply),
        },
    )
  }
  const selectedNav = ['results', 'target'].includes(page) ? 'chat' : page
  const discussionForum =
    result?.criteria.category === 'Company Bluesky posts'
      ? 'Bluesky'
      : result?.criteria.category === 'Reddit posts'
        ? 'Reddit'
        : /^Hacker News discussions(?: · past 90 days)?$/.test(result?.criteria.category ?? '')
          ? 'Hacker News'
          : undefined
  const announcements = result?.criteria.category === 'Company announcements'
  const sourceResults = announcements || !!discussionForum
  const resultNoun = announcements
    ? 'announcement'
    : discussionForum === 'Bluesky'
      ? 'post'
      : 'discussion'
  const activeRows = page === 'results' ? (result?.rows ?? []) : shown
  return (
    <div className={'shell ' + (collapsed ? 'collapsed' : '')}>
      <Sidebar
        active={selectedNav}
        menuOpen={menuOpen}
        setMenuOpen={setMenuOpen}
        collapsed={collapsed}
        onToggle={() => {
          localStorage.setItem('briefavane-rail', collapsed ? 'wide' : 'compact')
          setCollapsed(!collapsed)
        }}
        sample={sample}
        switchWorkspace={() => {
          localStorage.setItem('briefavane-report-mode', sample ? 'live' : 'sample')
          setSample(!sample)
        }}
      />
      <main className={'main ' + (page === 'chat' ? 'chat-page' : '')}>
        {
          <header
            className={
              'topbar ' + (['overview', 'reports', 'billing'].includes(page) ? 'report-topbar' : '')
            }
          >
            <span>
              Workspace <b>/</b>{' '}
              {page === 'results'
                ? 'Search results'
                : (pages.find((item) => item[0] === page)?.[1] ?? 'Research')}
            </span>
            {['results', 'leads'].includes(page) && (
              <button
                className="secondary"
                onClick={() => {
                  setAssistant(!assistant)
                  setFocused(null)
                }}
              >
                Ask NiceHunch
              </button>
            )}
          </header>
        }
        {notice && !focused && (
          <div className="notice" role="status">
            {notice}
            <button className="quiet" aria-label="Dismiss message" onClick={() => setNotice('')}>
              ×
            </button>
          </div>
        )}
        {page !== 'watchlists' && (
          <OutreachInbox visible={false} leads={leads} onChange={refresh} />
        )}
        {page === 'chat' && (
          <SearchSheet
            key={prompt}
            hasTarget={!!workspace.targetRun || !!targetRun}
            onTarget={async (target, brief) => {
              if (busy) return
              setBusy(true)
              await runAction(async () => {
                setTargetRun(await api<TargetRun>('targets', 'POST', { target, prompt: brief }))
                go('target')
              })
              setBusy(false)
            }}
            onOpenLead={open}
            runs={workspace.searches}
            leads={leads}
            saved={workspace.goal}
            onSaved={(goal) => setWorkspace((w) => ({ ...w, goal }))}
            initial={prompt}
            onSearch={(query, mode) => void run(query, mode)}
            busy={busy}
          />
        )}
        <div hidden={page !== 'conversation'}>
          <Assistant onOpenLead={open} rows={leads} standalone />
        </div>
        {page === 'target' && (
          <TargetResults
            initial={targetRun}
            onOpen={open}
            onSave={async (ids) => {
              await api('leads', 'POST', { ids })
              await refresh()
              go('leads')
            }}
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
                {result && !sourceResults && !result.autoSaved && (
                  <button
                    className="primary"
                    disabled={!selected.size}
                    onClick={() =>
                      void runAction(async () => {
                        await api('leads', 'POST', {
                          ids: [...selected],
                          watchId: result.watchId,
                          watchDate: result.watchDate,
                        })
                        await refresh()
                        go('leads')
                      })
                    }
                  >
                    Save {selected.size} {selected.size === 1 ? 'lead' : 'leads'}
                  </button>
                )}
              </div>
            </div>
            {result && sourceResults ? (
              <section
                aria-label={
                  announcements ? 'Company announcements' : discussionForum + ' ' + resultNoun + 's'
                }
                className="panel"
              >
                <h2 role="status" aria-atomic="true">
                  {result.sources?.length ?? 0} {discussionForum} {resultNoun}
                  {result.sources?.length === 1 ? '' : 's'}
                </h2>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    void runAction(async () => {
                      await api('watchlists', 'POST', { prompt, mode: 'web' })
                      await refresh()
                      go('watchlists')
                    })
                  }
                >
                  Save as watchlist
                </button>
                <ul>
                  {result.sources?.map((post) => (
                    <li key={post.url}>
                      <a href={post.url} target="_blank" rel="noreferrer">
                        {post.title}
                      </a>
                      <p className="fineprint">{post.description}</p>
                    </li>
                  ))}
                </ul>
                {result.warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </section>
            ) : (
              result && (
                <>
                  <div className="toolbar result-meta">
                    <span>
                      {result.mode === 'live'
                        ? 'Live directory'
                        : result.mode === 'website-sales'
                          ? result.scope || 'Website sales · reviewed batch'
                          : result.mode === 'web'
                            ? 'Internet research'
                            : 'Saved catalog'}{' '}
                      · {result.screened} screened
                    </span>
                    <strong>
                      {result.rows.length > 0 && result.rows.every((row) => row.tender)
                        ? `${result.rows.length} ${result.rows.length === 1 ? 'tender' : 'tenders'} · ${new Set(result.rows.map((row) => row.name)).size} distinct buyers`
                        : `${result.rows.length} ${result.autoSaved ? 'new leads saved' : 'matches'}`}
                      {result.requested && ` of ${result.requested} requested`}
                      {result.freshIds && ` · ${result.freshIds.length} new at last run`}
                    </strong>
                    {result.canExpandCompanies && (
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() => void run(prompt, undefined, 'hunter')}
                      >
                        {busy
                          ? 'Searching companies…'
                          : 'Expand companies with Hunter · ' + result.canExpandCompanies}
                      </button>
                    )}
                    {result.expandedBrief && (
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() => void run(result.expandedBrief!, 'web')}
                      >
                        Include older open postings
                      </button>
                    )}
                    {result.service && <span>{result.service} listed on clinic website</span>}
                    <span>{result.criteria.market}</span>
                    <span>
                      {result.criteria.contact === 'Any' ? 'Any contact' : result.criteria.contact}
                    </span>
                    {result.autoSaved ? (
                      <a className="text-link" href="#leads">
                        Open saved leads
                      </a>
                    ) : (
                      !result.freshIds && (
                        <>
                          {' '}
                          <button
                            className="secondary"
                            disabled={!(result.watchlistReady ?? !result.warnings.length)}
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
                        </>
                      )
                    )}
                  </div>
                  {result.profileChecks && (
                    <details className="check-summary">
                      <summary>Social profile checks ({result.profileChecks.attempted})</summary>
                      <p>
                        {result.profileChecks.matched}{' '}
                        {result.profileChecks.matched === 1 ? 'business' : 'businesses'} matched ·{' '}
                        {result.profileChecks.unavailable} websites unavailable
                      </p>
                    </details>
                  )}
                  {result.websiteChecks && (
                    <details className="check-summary">
                      <summary>Website checks ({result.websiteChecks.attempted})</summary>
                      <p>
                        {result.websiteChecks.readError} unavailable ·{' '}
                        {result.websiteChecks.noMatchingEmail} without a matching public email ·{' '}
                        {result.websiteChecks.unavailableMailDomain} with an unavailable email
                        domain
                      </p>
                    </details>
                  )}
                  {result.mode === 'live' && (
                    <details className="check-summary">
                      <summary>Website check breakdown</summary>
                      <p>
                        {result.scope} · {result.attempted} website checks attempted /{' '}
                        {result.listedWebsites} websites · {result.recoveredWebsites ?? 0} recovered
                        · {result.missingWebsites ?? 0} with no website link located ·{' '}
                        {result.unavailable} unavailable ·{' '}
                        {result.cached ? 'Cached check' : 'Checked'}{' '}
                        {new Date(result.checkedAt!).toLocaleTimeString()}
                      </p>
                    </details>
                  )}
                  {result.mode === 'web' && (
                    <section aria-label="Research sources">
                      <details open={!result.rows.length}>
                        <summary>{result.sources?.length ?? 0} research sources</summary>
                        {!result.sources?.length && (
                          <p>
                            {result.websiteChecks || result.profileChecks
                              ? 'No business pages qualified on this run.'
                              : 'Try a company name or a shorter search phrase.'}
                          </p>
                        )}
                        <ul>
                          {result.sources?.map((source) => (
                            <li key={source.url}>
                              <a href={source.url} target="_blank" rel="noreferrer">
                                {source.title}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </details>
                    </section>
                  )}
                  {result.reviews && (
                    <details>
                      <summary>
                        Website checks for {result.reviews.length} clinics ·{' '}
                        {result.checked?.slice(0, 10)}
                      </summary>
                      <ul>
                        {result.reviews.map((review) => (
                          <li key={review.source}>
                            <a href={review.source} target="_blank" rel="noreferrer">
                              {review.name}
                            </a>{' '}
                            · {review.presence}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {result.warnings.map((w) => (
                    <p className="warning" key={w}>
                      {w}
                    </p>
                  ))}
                  {eligibleForEmail.length > 0 && (
                    <div className="toolbar">
                      <button
                        className="secondary"
                        disabled={eligibleForEmail.length > 20}
                        onClick={() => setEmailBatch(eligibleForEmail)}
                      >
                        Find work emails ({eligibleForEmail.length})
                      </button>
                      {eligibleForEmail.length > 20 && (
                        <small>Select up to 20 named leads per run.</small>
                      )}
                    </div>
                  )}
                  <div className="panel">
                    <LeadTable
                      rows={result.rows}
                      active={focused?.id}
                      onOpen={open}
                      selected={selected}
                      onSelectAll={() =>
                        setSelected(
                          selected.size === result.rows.length
                            ? new Set()
                            : new Set(result.rows.map((row) => row.id)),
                        )
                      }
                      onSelect={
                        result.autoSaved
                          ? undefined
                          : (id) =>
                              setSelected((previous) => {
                                const next = new Set(previous)
                                if (next.has(id)) next.delete(id)
                                else next.add(id)
                                return next
                              })
                      }
                    />
                  </div>
                  {emailCandidates.length > 0 && (
                    <section className="panel chart" aria-label="People for email review">
                      <h2>People for email review</h2>
                      <p>
                        {emailCandidates.length} matched the role. The public search found no work
                        email for these people.
                      </p>
                      <div className="toolbar">
                        {unverifiedCandidates.length > 0 && (
                          <button
                            className="secondary"
                            onClick={() => setEmailBatch(unverifiedCandidates)}
                          >
                            Find work emails ({unverifiedCandidates.length})
                          </button>
                        )}
                        {verifiedCandidates.length > 0 && (
                          <button
                            className="secondary"
                            disabled={busy}
                            onClick={() =>
                              void runAction(async () => {
                                await api('leads', 'POST', {
                                  ids: verifiedCandidates.map((row) => row.id),
                                })
                                await refresh()
                                setNotice('Verified contacts saved to Leads.')
                              })
                            }
                          >
                            Save verified contacts
                          </button>
                        )}
                      </div>
                      <LeadTable rows={emailCandidates} active={focused?.id} onOpen={open} />
                    </section>
                  )}
                  <p className="fineprint">
                    Preview sources include public business pages and{' '}
                    <a href="https://www.openstreetmap.org/copyright">
                      © OpenStreetMap contributors
                    </a>
                    . Coverage varies by market.
                  </p>
                </>
              )
            )}
          </div>
        )}
        {page === 'leads' && (
          <div className="content">
            <div className="page-heading">
              <div>
                <h1>Leads</h1>
                <p>
                  {filter || status || marketFilter || contactFilter
                    ? shown.length + ' of ' + leads.length + ' saved leads match.'
                    : leads.length + (leads.length === 1 ? ' saved lead.' : ' saved leads.')}
                  {shown[0]?.market && shown.every((lead) => lead.market === shown[0].market) && (
                    <span className="list-market"> · {shown[0].market}</span>
                  )}
                </p>
              </div>
              <button
                className="primary"
                disabled={!shown.length}
                onClick={() => downloadLeads(shown)}
              >
                Export CSV
              </button>
            </div>
            <div className="panel leads-panel">
              <div className="toolbar filters">
                <input
                  aria-label="Search leads"
                  placeholder="Search names, roles or notes…"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
                <Select
                  aria-label="Status"
                  value={status}
                  onValueChange={(value) => setStatus(value)}
                >
                  <option value="">All statuses</option>
                  {['Shortlisted', 'Contacted', 'Replied', 'Opportunity', 'Dismissed'].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </Select>
                <Select
                  aria-label="Market"
                  value={marketFilter}
                  onValueChange={(value) => setMarketFilter(value)}
                >
                  <option value="">All markets</option>
                  {[...new Set(leads.map((l) => l.market))].map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </Select>
                <Select
                  aria-label="Contact filter"
                  value={contactFilter}
                  onValueChange={(value) => setContactFilter(value)}
                >
                  <option value="">Any contact</option>
                  <option value="both">Email and phone</option>
                  <option value="email">Public email</option>
                  <option value="verified-email">Verified work email</option>
                  <option value="phone">Public phone</option>
                  <option value="profile">Personal LinkedIn</option>
                </Select>
                {(filter || status || marketFilter || contactFilter) && (
                  <button
                    className="quiet"
                    onClick={() => {
                      setFilter('')
                      setStatus('')
                      setMarketFilter('')
                      setContactFilter('')
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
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
              </div>
              <button className="primary" onClick={() => go('chat')}>
                New search
              </button>
            </div>
            <OutreachInbox visible leads={leads} onChange={refresh} />
            <DirectoryWatches onRun={refresh} />
            <MondayWatch onRun={refresh} templates={workspace.templates ?? []} />
            {workspace.watchlists.length > 0 && (
              <div className="panel ledger">
                {workspace.watchlists.map((w) => (
                  <div className="watch-row" key={w.id}>
                    <div>
                      <strong>{w.prompt}</strong>
                      <small>
                        {w.discussions?.length ?? w.leadIds.length}{' '}
                        {w.sourceKind ?? (w.discussions ? 'discussions' : 'matches')} · {w.newCount}{' '}
                        new at last run · {new Date(w.date).toLocaleDateString()}
                      </small>
                    </div>
                    <div className="toolbar">
                      {w.discussions ? (
                        <details>
                          <summary>
                            New {w.sourceKind ?? 'discussions'} ({w.newCount})
                          </summary>
                          {w.newCount ? (
                            <ul>
                              {w.discussions
                                .filter((post) => post.fresh)
                                .map((post) => (
                                  <li key={post.id}>
                                    <a href={post.url} target="_blank" rel="noreferrer">
                                      {post.title}
                                    </a>
                                  </li>
                                ))}
                            </ul>
                          ) : (
                            <p>No new {w.sourceKind ?? 'discussions'} on this run.</p>
                          )}
                        </details>
                      ) : (
                        <button
                          className="secondary"
                          onClick={() =>
                            void runAction(async () => {
                              const snapshot = await api<Search>('watchlists/' + w.id + '/results')
                              setResult(snapshot)
                              setSelected(new Set(snapshot.freshIds))
                              setPrompt(w.prompt)
                              setFocused(null)
                              go('results')
                            })
                          }
                        >
                          Open results
                        </button>
                      )}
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
                ))}
              </div>
            )}
          </div>
        )}
        {page === 'templates' && (
          <Templates
            items={workspace.templates ?? []}
            lead={leads[0]}
            onSave={(item) =>
              setWorkspace((w) => ({
                ...w,
                templates: [item, ...(w.templates ?? []).filter((t) => t.id !== item.id)],
              }))
            }
          />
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
      {emailBatch && (
        <WorkEmailBatch
          leads={emailBatch}
          onClose={() => setEmailBatch(null)}
          onEnriched={applyWorkEmails}
        />
      )}
      {focused && (
        <Evidence
          key={focused.id}
          notice={notice}
          templates={workspace.templates ?? []}
          lead={focused}
          onClose={() => setFocused(null)}
          onEnriched={(updated) => applyWorkEmails([updated])}
          onUpdate={
            leads.some((l) => l.id === focused.id)
              ? (fields) =>
                  void runAction(async () => {
                    await api('leads/' + encodeURIComponent(focused.id), 'PATCH', fields)
                    setFocused((current) =>
                      current?.id === focused.id ? { ...current, ...fields } : current,
                    )
                    await refresh()
                    setNotice('Lead updated.')
                  })
              : undefined
          }
        />
      )}
      {assistant && (
        <Assistant
          onOpenLead={(lead) => setFocused(leads.find((l) => l.id === lead.id) ?? lead)}
          rows={activeRows}
          onClose={() => setAssistant(false)}
        />
      )}
    </div>
  )
}
