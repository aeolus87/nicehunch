import { Select } from '../components/Controls'
import { useState } from 'react'
import { downloadLeads, type Lead, type Workspace } from './api'
import { Funnel, Plot } from './ReportCharts'
import { countStage, percent, periods, total, within } from './report-data'

type Props = {
  workspace: Workspace
  leads: Lead[]
  overview?: boolean
  onGo: (page: string) => void
  initialTab?: string
  embedded?: boolean
}
type Metric = [string, string | number, string?]
const colors = ['#00996e', '#075c55', '#86cbb4']
const number = (n: number) => n.toLocaleString()

function Metrics({ values, dark = false }: { values: Metric[]; dark?: boolean }) {
  return (
    <div className={'metrics report-metrics ' + (dark ? 'outreach-metrics' : '')}>
      {values.map(([label, value, note]) => (
        <div className="panel metric" key={label}>
          <span>{label}</span>
          <strong>{typeof value === 'number' ? number(value) : value}</strong>
          {note && <small>{note}</small>}
        </div>
      ))}
    </div>
  )
}
function Ledger({
  title,
  description,
  headers,
  rows,
}: {
  title: string
  description: string
  headers: string[]
  rows: (string | number)[][]
}) {
  return (
    <section className="panel report-ledger">
      <div className="ledger-caption">
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {headers.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((cells, i) => (
              <tr key={i}>
                {cells.map((cell, j) => (
                  <td key={j}>{typeof cell === 'number' ? number(cell) : cell}</td>
                ))}
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={headers.length} className="empty">
                  Activity will appear here as you use NiceHunch.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}
export function Reports({ workspace, leads, overview, onGo, initialTab, embedded }: Props) {
  const [tab, setTab] = useState(initialTab ?? 'Research')
  const [range, setRange] = useState('30')
  const [market, setMarket] = useState('')
  const [industry, setIndustry] = useState('')
  const [channel, setChannel] = useState('')
  const days = Number(range)
  const matchesScope = (location: string | undefined, kind: string | undefined) =>
    (!market || location === market || location?.startsWith(market + ', ')) &&
    (!industry || industry === kind)
  const runs = workspace.searches.filter(
    (r) => matchesScope(r.market, r.category) && within(r.date, days),
  )
  const previous = workspace.searches.filter(
    (r) => matchesScope(r.market, r.category) && within(r.date, days, days),
  )
  const visible = leads.filter(
    (l) =>
      matchesScope(l.market, l.kind) && (!channel || (channel === 'email' ? l.email : l.phone)),
  )
  const saved = visible.filter((l) => within(l.savedAt, days)).length
  const screened = total(runs, 'screened'),
    matched = total(runs, 'matched'),
    contacts = total(runs, 'contacts')
  const markets = Array.from(
    new Set(
      [
        ...workspace.searches.map((r) => r.market),
        ...leads.map((l) => l.market.split(',')[0]),
      ].filter((m): m is string => !!m),
    ),
  )
  const industries = Array.from(
    new Set(
      [...workspace.searches.map((r) => r.category), ...leads.map((l) => l.kind)].filter(
        (m): m is string => !!m,
      ),
    ),
  )
  const replies = visible.filter((l) => l.status === 'Replied')
  const touched = visible.filter((l) => within(l.statusAt, days))
  const contacted = countStage(touched, 'Contacted'),
    replied = countStage(touched, 'Replied'),
    opportunities = countStage(touched, 'Opportunity')
  const stageRun = periods(
    touched,
    (l) => l.statusAt,
    (l) => Number(l.status === 'Contacted'),
    days,
  )
  const replyRun = periods(
    touched,
    (l) => l.statusAt,
    (l) => Number(l.status === 'Replied'),
    days,
  )
  const trend = periods(
    runs,
    (r) => r.date,
    (r) => r.matched,
    days,
    overview ? days : 5,
  )
  const compare = (label: string, current: number, prior: number) =>
    [
      label,
      current,
      prior
        ? (current - prior > 0 ? '+' : '') +
          (((current - prior) * 100) / prior).toFixed(1) +
          '% vs. prior period'
        : 'No prior-period activity',
    ] as Metric
  const timeline = workspace.searches
    .map((run) => [run.date, 'You', 'Research', run.prompt])
    .concat(workspace.watchlists.map((w) => [w.date, 'You', 'Watchlist', w.prompt]))
    .sort((a, b) => b[0].localeCompare(a[0]))
    .filter((row) => within(row[0], days))
  const weekly = periods(
    workspace.searches,
    (run) => run.date,
    () => 1,
    56,
    8,
  )
  const usageEvents = workspace.usageEvents ?? []
  const allUsage = [
    ...workspace.searches.map((r) => ({
      date: r.date,
      label: r.prompt,
      source: 'Web',
      results: r.matched,
    })),
    ...usageEvents,
  ]
    .filter((event) => within(event.date, 56))
    .sort((a, b) => b.date.localeCompare(a.date))
  const contactIds = new Set(runs.flatMap((run) => run.contactIds ?? []))
  const savedWithContact = visible.filter(
    (lead) => contactIds.has(lead.id) && within(lead.savedAt, days),
  ).length
  const isOutreach = tab === 'Outreach',
    usage = tab === 'Usage & cost'
  const title = overview
    ? 'Overview'
    : embedded
      ? 'Usage & Billing'
      : tab === 'Research'
        ? 'Research reports'
        : 'Reports'
  const dateControl = (
    <Select aria-label="Date range" value={range} onValueChange={(value) => setRange(value)}>
      <option value="30">Last 30 days</option>
      <option value="7">Last 7 days</option>
    </Select>
  )
  return (
    <div className="reports-view">
      <div className="page-heading report-heading">
        <div>
          {!overview && !embedded && !isOutreach && !usage && (
            <span className="report-kicker">REPORTS</span>
          )}
          <h1>{title}</h1>
          {overview && <p>Operational view of your markets, leads, and next best actions.</p>}
        </div>
        {overview && dateControl}
      </div>
      {!overview && !embedded && (
        <div className="tabs">
          {['Research', 'Outreach', 'Usage & cost'].map((value) => (
            <button
              key={value}
              aria-pressed={tab === value}
              className={tab === value ? 'current' : ''}
              onClick={() => setTab(value)}
            >
              {value}
            </button>
          ))}
        </div>
      )}
      {!overview && !usage && (
        <div className="toolbar report-filters">
          {dateControl}
          <Select aria-label="Market" value={market} onValueChange={(value) => setMarket(value)}>
            <option value="">All markets</option>
            {markets.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </Select>
          <Select
            aria-label="Industry"
            value={industry}
            onValueChange={(value) => setIndustry(value)}
          >
            <option value="">All industries</option>
            {industries.map((i) => (
              <option key={i}>{i}</option>
            ))}
          </Select>
          {isOutreach && (
            <Select
              aria-label="Published contact channel"
              value={channel}
              onValueChange={(value) => setChannel(value)}
            >
              <option value="">All contacts</option>
              <option value="email">Public email</option>
              <option value="phone">Public phone</option>
            </Select>
          )}
          {!isOutreach && (
            <button
              className="primary"
              disabled={!visible.length}
              onClick={() => downloadLeads(visible)}
            >
              Export CSV
            </button>
          )}
        </div>
      )}
      {overview ? (
        <>
          <Metrics
            values={[
              compare('New matches', matched, total(previous, 'matched')),
              ['Needs review', countStage(leads, 'Shortlisted'), 'Saved leads awaiting review'],
              ['Follow-ups due', '—', 'Scheduling unavailable in this build'],
              [
                'Replies this week',
                replies.filter((l) => within(l.statusAt, 7)).length,
                'Manually logged status',
              ],
            ]}
          />
          <div className="report-grid overview-grid">
            <Plot
              title="New matches vs. replies"
              legend="header"
              labels={trend.labels}
              series={[
                { label: 'New matches', values: trend.values, color: colors[0] },
                {
                  label: 'Replies',
                  values: periods(
                    replies,
                    (l) => l.statusAt,
                    () => 1,
                    days,
                    days,
                  ).values,
                  color: '#0f172a',
                  dashed: true,
                },
              ]}
            />
            <Plot
              title="Matches by industry"
              legend="header"
              labels={industries.slice(0, 5)}
              bars
              series={[
                {
                  label: 'This period',
                  color: colors[0],
                  values: industries.slice(0, 5).map((i) =>
                    total(
                      runs.filter((r) => r.category === i),
                      'matched',
                    ),
                  ),
                },
                {
                  label: 'Prior period',
                  color: '#bcc9d6',
                  values: industries.slice(0, 5).map((i) =>
                    total(
                      previous.filter((r) => r.category === i),
                      'matched',
                    ),
                  ),
                  dashed: true,
                },
              ]}
            />
          </div>
          <div className="report-grid overview-grid">
            <Ledger
              title="Watchlist updates"
              description="Key changes from your tracked searches."
              headers={['Search', 'Matches', 'New', 'Refreshed']}
              rows={workspace.watchlists
                .slice(0, 4)
                .map((w) => [
                  w.prompt,
                  w.discussions?.length ?? w.leadIds.length,
                  w.newCount,
                  new Date(w.date).toLocaleDateString(),
                ])}
            />
            <section className="panel dark report-card action-card">
              <h2>Action queue</h2>
              <p>Next steps from your latest activity.</p>
              {[
                [
                  `Review ${countStage(leads, 'Shortlisted')} shortlisted leads`,
                  'Leads you saved for review',
                  'Review',
                  'leads',
                ],
                [
                  'Check watchlist changes',
                  'Compare saved search results',
                  'Watchlists',
                  'watchlists',
                ],
                [
                  `Review ${replies.length} logged replies`,
                  'Open saved leads to update their status',
                  'Open leads',
                  'leads',
                ],
              ].map(([label, sub, action, target]) => (
                <div className="action-item" key={label}>
                  <div>
                    <strong>{label}</strong>
                    <small>{sub}</small>
                  </div>
                  <button className="primary" onClick={() => onGo(target)}>
                    {action}
                  </button>
                </div>
              ))}
            </section>
          </div>
          <Ledger
            title="Recent workspace activity"
            description="A running log of research and watchlist changes."
            headers={['Time', 'Actor', 'Activity', 'Details']}
            rows={timeline
              .slice(0, 6)
              .map(([date, ...rest]) => [new Date(date).toLocaleTimeString(), ...rest])}
          />
        </>
      ) : usage ? (
        <>
          <Metrics
            values={[
              ['Monthly allowance', 'Preview', 'Charges disabled'],
              ['Used', '0 credits', 'This cycle'],
              ['Remaining', '—', 'No paid allowance'],
              ['Cost per unlocked business', '—', 'Billing unavailable'],
            ]}
          />
          <div className="report-grid">
            <Plot
              title="Weekly usage"
              subtitle="Recorded workspace activity by source · last 8 weeks"
              labels={weekly.labels}
              bars
              stacked
              legend="side"
              series={[
                { label: 'Web', values: weekly.values, color: '#00996e' },
                {
                  label: 'MCP',
                  values: periods(
                    usageEvents.filter((event) => event.source === 'MCP'),
                    (event) => event.date,
                    () => 1,
                    56,
                    8,
                  ).values,
                  color: '#43bf98',
                  pattern: 'stripe',
                },
                {
                  label: 'Watchlists',
                  values: periods(
                    usageEvents.filter((event) => event.source === 'Watchlists'),
                    (event) => event.date,
                    () => 1,
                    56,
                    8,
                  ).values,
                  color: '#60c5a6',
                  pattern: 'dots',
                },
              ]}
            />
            <section className="panel dark report-card">
              <h2>Monthly allowance</h2>
              <p>Preview workspace</p>
              <progress aria-label="Credits charged" value={0} max={1} />
              <div className="action-item">
                <span>Businesses saved</span>
                <b>{leads.length}</b>
              </div>
              <div className="action-item">
                <span>Credits charged</span>
                <b>0</b>
              </div>
            </section>
          </div>
          <Ledger
            title="Recent usage"
            description="Search activity recorded by this workspace."
            headers={['Time', 'Search or list', 'Source', 'Results', 'Credits']}
            rows={allUsage.map((event) => [
              new Date(event.date).toLocaleString(),
              event.label,
              event.source,
              event.results,
              0,
            ])}
          />
        </>
      ) : isOutreach ? (
        <>
          <Metrics
            dark
            values={[
              ['Contacted', contacted, 'Current stage · manually logged'],
              ['Replied', replied, 'Current stage · manually logged'],
              ['Reply rate', '—', 'Send and reply events unavailable'],
              ['Opportunities', opportunities, 'Current stage · manually logged'],
            ]}
          />
          <div className="report-grid">
            <Plot
              title="Weekly outreach"
              subtitle="Contacts and replies by last manually logged stage change"
              labels={stageRun.labels}
              bars
              series={[
                { label: 'Contacted', values: stageRun.values, color: colors[0] },
                { label: 'Replied', values: replyRun.values, color: colors[2], pattern: 'stripe' },
              ]}
            />
            <Funnel
              title="Current lead stages"
              tapered
              rows={[
                ['Contacted', contacted],
                ['Replied', replied],
                ['Opportunity', opportunities],
              ]}
            />
          </div>
          <Ledger
            title="Outreach by market"
            description="Current lead stages for the selected period."
            headers={['Market', 'Contacted', 'Replied', 'Opportunities']}
            rows={markets.map((m) => {
              const set = touched.filter((l) => l.market.startsWith(m + ', '))
              return [
                m,
                countStage(set, 'Contacted'),
                countStage(set, 'Replied'),
                countStage(set, 'Opportunity'),
              ]
            })}
          />
        </>
      ) : (
        <>
          <Metrics
            values={[
              compare('Screened', screened, total(previous, 'screened')),
              compare('Matched', matched, total(previous, 'matched')),
              compare('Public contact', contacts, total(previous, 'contacts')),
              ['Saved', saved, 'Newly saved in this period'],
            ]}
          />
          <div className="report-grid">
            <Plot
              title="Weekly matched leads"
              legend="side"
              subtitle="Matches by market over the selected period"
              labels={trend.labels}
              series={([...new Set(runs.map((r) => r.market).filter(Boolean))].slice(0, 3).length
                ? [...new Set(runs.map((r) => r.market).filter(Boolean))].slice(0, 3)
                : ['All markets']
              ).map((m, i) => ({
                label: m!,
                values: periods(
                  runs.filter((r) => m === 'All markets' || r.market === m),
                  (r) => r.date,
                  (r) => r.matched,
                  days,
                  5,
                ).values,
                color: colors[i],
                dashed: i > 0,
              }))}
            />
            <Funnel
              title="Research funnel"
              rows={[
                ['Screened', screened],
                ['Matched', matched],
                ['Public contact', contacts],
                ['Saved with contact', savedWithContact],
              ]}
            />
          </div>
          <Ledger
            title="Market comparison"
            description="Research performance by market for the selected period."
            headers={[
              'Market',
              'Screened',
              'Matched',
              'Public contact',
              'Contact coverage',
              'Saved',
            ]}
            rows={markets
              .filter((m) => !market || market === m)
              .map((m) => {
                const set = runs.filter((r) => r.market === m)
                const n = total(set, 'matched'),
                  c = total(set, 'contacts')
                return [
                  m,
                  total(set, 'screened'),
                  n,
                  c,
                  percent(c, n),
                  visible.filter((l) => l.market.startsWith(m + ', ') && within(l.savedAt, days))
                    .length,
                ]
              })}
          />
        </>
      )}
    </div>
  )
}
