import { Chart, green } from './Charts'
import { Table, Funnel } from './Panels'
import { markets, outreach, usage, activity, watches } from './records'
const values = [
  20, 24, 20, 22, 29, 31, 25, 27, 33, 25, 29, 27, 35, 44, 36, 41, 36, 43, 53, 44, 50, 38, 59, 55,
  69, 54, 45, 40, 43, 55, 50,
]
const weeks = ['Mar 3', 'Mar 10', 'Mar 17', 'Mar 24', 'Mar 31']
export const marketHeads = [
  'Market',
  'Screened',
  'Qualified',
  'Public contact',
  'Contact coverage',
  'Saved',
]
export function Overview({ go }: { go: (s: string) => void }) {
  return (
    <>
      <div className="sample-row overview-plots">
        <Chart
          title="New matches vs. replies"
          placement="top"
          labels={values.map((_, i) => 'Mar ' + (i + 1))}
          max={80}
          step={20}
          area
          series={[
            { label: 'New matches (421)', values, color: green },
            {
              label: 'Replies (112)',
              values: [
                5, 8, 6, 7, 10, 8, 9, 8, 5, 9, 9, 5, 9, 9, 5, 10, 8, 7, 8, 6, 10, 12, 8, 8, 9, 12,
                10, 8, 9, 12, 9,
              ],
              color: '#142238',
              dash: '6 5',
            },
          ]}
        />
        <Chart
          title="Matches by industry"
          placement="top"
          labels={['SaaS', 'Fintech', 'Logistics', 'Healthtech', 'Manufacturing']}
          max={160}
          step={40}
          bars
          series={[
            { label: 'This period', values: [142, 96, 64, 58, 61], color: green },
            { label: 'Prior period', values: [118, 72, 49, 44, 46], color: '#d4dce4' },
          ]}
        />
      </div>
      <div className="sample-row overview-actions">
        <Table
          title="Watchlist updates"
          sub="Key changes from your tracked markets."
          heads={['Market', 'Signal', 'Change (30d)', 'Notable activity']}
          rows={watches}
        />
        <section className="sample-panel ink">
          <h2>Action queue</h2>
          <p>High-impact next steps from your latest activity.</p>
          {[
            ['Review 97 new matches', 'High fit, not yet triaged', 'Review', 'leads'],
            ['Follow up with 12 leads', 'Due in the next 2 days', 'Review leads', 'leads'],
            ['Reply to 6 open threads', 'Waiting on your response', 'Connections', 'connections'],
          ].map(([a, b, c, d]) => (
            <div className="queue-row" key={a}>
              <input type="checkbox" aria-label={a} />
              <div>
                <b>{a}</b>
                <small>{b}</small>
              </div>
              <button onClick={() => go(d)}>{c}</button>
            </div>
          ))}
        </section>
      </div>
      <Table
        title="Recent workspace activity"
        sub="A running log of key work in Acme Growth."
        heads={['Time', 'Actor', 'Activity', 'Details']}
        rows={activity}
      />
    </>
  )
}
export function Research() {
  return (
    <>
      <div className="sample-row research-plots">
        <Chart
          title="Weekly qualified leads"
          subtitle="Qualified leads by market, last 30 days"
          placement="side"
          labels={weeks}
          max={1200}
          step={200}
          series={[
            {
              label: 'Manchester',
              detail: '1,041',
              values: [700, 770, 860, 920, 1041],
              color: green,
            },
            {
              label: 'Sydney',
              detail: '726',
              values: [470, 530, 605, 670, 726],
              color: '#075746',
              dash: '8 5',
            },
            {
              label: 'Manila',
              detail: '451',
              values: [245, 285, 356, 390, 451],
              color: '#07825b',
              dash: '2 4',
            },
          ]}
        />
        <Funnel />
      </div>
      <Table
        title="Market comparison"
        sub="Research performance by market, last 30 days"
        heads={marketHeads}
        rows={markets}
      />
    </>
  )
}
export function Outreach() {
  return (
    <>
      <div className="sample-row outreach-plots">
        <Chart
          title="Weekly outreach"
          subtitle="Contacts and replies, by week and event source (last 30 days)"
          labels={['Mar 3 – Mar 9', 'Mar 10 – Mar 16', 'Mar 17 – Mar 23', 'Mar 24 – Mar 30']}
          placement="bottom"
          max={700}
          step={100}
          bars
          series={[
            {
              label: 'Contacted · Inbox-synced',
              color: '#009868',
              group: 0,
              values: [455, 509, 567, 567],
            },
            { label: 'Manually logged', color: '#9ee5c8', group: 0, values: [87, 109, 86, 56] },
            {
              label: 'Replied · Inbox-synced',
              color: '#6bcda9',
              pattern: 'stripe',
              group: 1,
              values: [75, 90, 98, 98],
            },
            {
              label: 'Manually logged',
              color: '#c1eddc',
              pattern: 'stripe',
              group: 1,
              values: [11, 13, 13, 14],
            },
          ]}
        />
        <Funnel out />
      </div>
      <Table
        title="Outreach by list"
        sub="Performance across your outreach lists (last 30 days)"
        heads={[
          'List',
          'Contacted',
          'Contacted (inbox-synced)',
          'Contacted (manual)',
          'Replied',
          'Replied (inbox-synced)',
          'Replied (manual)',
          'Reply rate',
          'Opportunities',
        ]}
        rows={outreach}
      />
    </>
  )
}
export function Usage({ go }: { go: (s: string) => void }) {
  const totals = [9280, 11346, 13912, 12487, 16801, 18655, 20231, 21412],
    web = [4600, 5600, 6450, 5900, 8000, 9200, 9650, 10800],
    mcp = [2400, 3150, 4300, 3700, 5300, 5500, 6500, 6800]
  return (
    <>
      <div className="sample-row usage-plots">
        <Chart
          title="Weekly usage"
          subtitle="Credits used by source, last 8 weeks"
          placement="side"
          bars
          max={25000}
          step={5000}
          labels={['Jan 6', 'Jan 13', 'Jan 20', 'Jan 27', 'Feb 3', 'Feb 10', 'Feb 17', 'Feb 24']}
          series={[
            { label: 'Web', detail: '17,658  (54.4%)', color: '#03af75', group: 0, values: web },
            {
              label: 'MCP',
              detail: '9,744  (30.0%)',
              color: '#99e2bf',
              pattern: 'stripe',
              group: 0,
              values: mcp,
            },
            {
              label: 'Watchlists',
              detail: '5,078  (15.6%)',
              color: '#c2efd9',
              pattern: 'dots',
              group: 0,
              values: totals.map((t, i) => t - web[i] - mcp[i]),
            },
          ]}
        />
        <section className="sample-panel ink allowance">
          <h2>Monthly allowance</h2>
          <div>
            <strong>32,480 / 50,000</strong> credits <b>64.9%</b>
          </div>
          <progress value={32480} max={50000} />
          {[
            ['Businesses unlocked', '135,214'],
            ['Est. cost this cycle', '$7,795.20'],
            ['Cost per unlocked business', '$0.24'],
          ].map(([a, b]) => (
            <p key={a}>
              {a}
              <b>{b}</b>
            </p>
          ))}
          <button onClick={() => go('billing')}>View plan</button>
        </section>
      </div>
      <Table
        title="Recent usage"
        sub="Latest credit activity across web, API (MCP), and connected agents."
        heads={['Time', 'Search or list', 'Source', 'Businesses unlocked', 'Credits']}
        rows={usage}
      />
    </>
  )
}
