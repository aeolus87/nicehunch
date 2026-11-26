import { useState } from 'react'
import { Overview, Research, Outreach, Usage, marketHeads } from './Views'
import { markets } from './records'
import './sample.css'
const tabs = ['Research', 'Outreach', 'Usage & cost']
const metrics = [
  [
    ['New matches', '421', '↗ +18%'],
    ['Needs review', '97', '↗ +6%'],
    ['Follow-ups due', '64', '↘ −12%'],
    ['Replies this week', '28', '↗ +40%'],
  ],
  [
    ['Screened', '28,417', '+12.6%'],
    ['Matched', '7,846', '+18.4%'],
    ['Public contact', '5,921', '+17.1%'],
    ['Saved', '1,308', '+14.9%'],
  ],
  [
    ['Contacted', '2,436', '2,098', '338'],
    ['Replied', '412', '361', '51'],
    ['Reply rate', '16.9%', '17.2%', '15.1%'],
    ['Opportunities', '57', '42', '15'],
  ],
  [
    ['Monthly allowance', '50,000 credits', ''],
    ['Used', '32,480 credits', '64.9% of allowance'],
    ['Remaining', '17,520 credits', '35.1% left'],
    ['Cost per unlocked business', '$0.24', 'Sample cycle estimate'],
  ],
]
function exportCsv() {
  const a = document.createElement('a')
  const url = URL.createObjectURL(
    new Blob(
      [[marketHeads, ...markets].map((r) => r.map((v) => '"' + v + '"').join(',')).join('\r\n')],
      { type: 'text/csv' },
    ),
  )
  a.href = url
  a.download = 'acme-growth-market-comparison.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 100)
}
function Scope({ value }: { value: string }) {
  return (
    <span className="sample-scope" title="Scope of this sample report">
      {value}
    </span>
  )
}
export function SampleReports({ overview, go }: { overview: boolean; go: (s: string) => void }) {
  const [tab, setTab] = useState(tabs[0])
  const idx = overview ? 0 : tabs.indexOf(tab) + 1
  return (
    <div className={'sample sample-' + idx}>
      <header className="sample-heading">
        <div>
          {idx === 1 && <small>REPORTS</small>}
          <h1>{['Overview', 'Research reports', 'Reports', 'Reports'][idx]}</h1>
          {overview && <p>Operational view of your markets, leads, and next best actions.</p>}
        </div>
        {overview && <Scope value="Last 30 days" />}
      </header>
      {!overview && (
        <div className="sample-tabs">
          {tabs.map((t) => (
            <button
              key={t}
              aria-pressed={tab === t}
              className={tab === t ? 'on' : ''}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </div>
      )}
      {(idx === 1 || idx === 2) && (
        <div className="sample-filters">
          {['Last 30 days', 'All markets', 'All lists', ...(idx === 2 ? ['All channels'] : [])].map(
            (v) => (
              <Scope value={v} key={v} />
            ),
          )}
          {idx === 1 && <button onClick={exportCsv}>↓ Export CSV</button>}
        </div>
      )}
      <div className="sample-metrics">
        {metrics[idx].map(([name, value, note, manual], i) => (
          <section className="sample-panel" key={name}>
            <label>{name}</label>
            <div>
              <strong>{value}</strong>
              {idx === 0 && <em>{note}</em>}
              {idx === 2 && (
                <aside>
                  <span>● {note} inbox-synced</span>
                  <span>● {manual} manually logged</span>
                </aside>
              )}
            </div>
            {idx === 0 && <small>vs. prior {i === 3 ? '7' : '30'} days</small>}
            {idx === 1 && (
              <small>
                <b>▲ {note}</b> vs. prior 30 days
              </small>
            )}
            {idx === 3 && <small>{note}</small>}
          </section>
        ))}
      </div>
      {overview ? (
        <Overview go={go} />
      ) : idx === 1 ? (
        <Research />
      ) : idx === 2 ? (
        <Outreach />
      ) : (
        <Usage go={go} />
      )}
    </div>
  )
}
