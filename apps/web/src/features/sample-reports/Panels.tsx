import { useState } from 'react'
export function Table({
  title,
  sub,
  heads,
  rows,
}: {
  title: string
  sub: string
  heads: string[]
  rows: (string | number)[][]
}) {
  const [sort, setSort] = useState<{ col: number; dir: number } | null>(null)
  const cell = (v: string | number) => String(v).replaceAll(',', '').replace('%', '')
  const ordinary = rows.filter((r) => r[0] !== 'Total'),
    foot = rows.filter((r) => r[0] === 'Total')
  if (sort)
    ordinary.sort(
      (a, b) =>
        cell(a[sort.col]).localeCompare(cell(b[sort.col]), 'en', { numeric: true }) * sort.dir,
    )
  return (
    <section className="sample-panel sample-table">
      <header>
        <h2>{title}</h2>
        <p>{sub}</p>
      </header>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {heads.map((v, i) => (
                <th key={i}>
                  <button onClick={() => setSort({ col: i, dir: sort?.col === i ? -sort.dir : 1 })}>
                    {v} <small>{sort?.col === i ? (sort.dir === 1 ? '▴' : '▾') : '⌃'}</small>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...ordinary, ...foot].map((row, i) => (
              <tr key={i} className={row[0] === 'Total' ? 'total' : ''}>
                {row.map((v, j) => (
                  <td key={j}>
                    {['Signal', 'Actor', 'Source'].includes(heads[j]) ? (
                      <span
                        className={
                          'chip ' + (['Claude', 'Codex'].includes(String(v)) ? 'agent' : '')
                        }
                      >
                        {v}
                      </span>
                    ) : (
                      v
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
export function Funnel({ out = false }: { out?: boolean }) {
  const stages = out
    ? ['Contacted', 'Replied', 'Qualified', 'Opportunity']
    : ['Screened', 'Qualified', 'Public contact', 'Saved']
  const values = out ? ['2,436', '412', '163', '57'] : ['28,417', '7,846', '5,921', '1,308']
  const pct = out ? ['100', '16.9', '6.7', '2.3'] : ['100', '27.6', '20.8', '4.6']
  return (
    <section className={'sample-panel sample-funnel ' + (out ? 'taper' : '')}>
      <h2>{out ? 'Outreach conversion funnel' : 'Research funnel'}</h2>
      <p>{out ? 'From contacted to opportunity' : 'Lead flow'} (last 30 days)</p>
      <div>
        {stages.map((s, i) => (
          <div className="stage-row" key={s}>
            <b>{s}</b>
            <div className="stage-track">
              <span
                style={{
                  width: (out ? [100, 82, 66, 52] : [100, 51, 42, 11])[i] + '%',
                  background: (out
                    ? ['#00794f', '#5bcfa0', '#b3ead4', '#cff8e8']
                    : ['#009e70', '#42be97', '#5bc6a2', '#a5e6cc'])[i],
                }}
              >
                {(out || i < 3) && values[i]} {out && ' (' + pct[i] + '%)'}
              </span>
              {!out && i === 3 && <strong>{values[i]}</strong>}
            </div>
            {!out && <label>{pct[i]}%</label>}
          </div>
        ))}
      </div>
    </section>
  )
}
