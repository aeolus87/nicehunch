import { useId } from 'react'

type Series = {
  label: string
  values: number[]
  color: string
  dashed?: boolean
  pattern?: 'stripe' | 'dots'
}
type PlotProps = {
  title: string
  subtitle?: string
  labels: string[]
  series: Series[]
  bars?: boolean
  stacked?: boolean
  legend?: 'header' | 'side' | 'footer'
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
const format = (value: number) => value.toLocaleString()

export function Plot({
  title,
  subtitle,
  labels,
  series,
  bars,
  stacked,
  legend = 'footer',
}: PlotProps) {
  const id = useId()
  const totals = labels.map((_, i) => sum(series.map((line) => line.values[i] ?? 0)))
  const peak = Math.max(1, ...(stacked ? totals : series.flatMap((line) => line.values)))
  const magnitude = 10 ** Math.floor(Math.log10(peak / 4))
  const step = Math.max(
    1,
    ([1, 2, 2.5, 5, 10].find((n) => n * magnitude >= peak / 4) ?? 10) * magnitude,
  )
  const ticks = Math.ceil(peak / step)
  const left = 50,
    right = 607,
    top = 20,
    bottom = 160
  const gap = (right - left) / Math.max(1, labels.length)
  const x = (i: number) =>
    bars
      ? left + gap * (i + 0.5)
      : left + 7 + ((right - left - 14) * i) / Math.max(1, labels.length - 1)
  const y = (value: number) => bottom - ((bottom - top) * value) / (step * ticks)
  const barWidth = Math.min(stacked ? 42 : 36, (gap * 0.7) / (stacked ? 1 : series.length))
  const labelEvery = Math.max(1, Math.ceil(labels.length / 8))
  const key = (
    <div className={'chart-key chart-key-' + legend}>
      {series.map((line, i) => (
        <div key={line.label} className="chart-key-entry">
          <svg aria-hidden="true" width="22" height="12" viewBox="0 0 22 12">
            {bars ? (
              <rect
                x="4"
                width="12"
                height="12"
                rx="2"
                fill={line.pattern ? `url(#${id}-${i})` : line.color}
              />
            ) : (
              <line
                x1="1"
                x2="21"
                y1="6"
                y2="6"
                stroke={line.color}
                strokeWidth="2.5"
                strokeDasharray={i === 2 ? '2 3' : line.dashed ? '5 3' : undefined}
              />
            )}
          </svg>
          <span>
            {line.label}
            {legend === 'header' && !bars && ` (${format(sum(line.values))})`}
          </span>
          {legend === 'side' && <strong>{format(sum(line.values))}</strong>}
        </div>
      ))}
      {stacked && (
        <div className="chart-key-total">
          <span>Total</span>
          <strong>{format(sum(totals))}</strong>
        </div>
      )}
    </div>
  )
  return (
    <section className="panel report-card detailed-chart">
      <div className="chart-heading">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {legend === 'header' && key}
      </div>
      <div className={'plot-layout ' + (legend === 'side' ? 'plot-with-key' : '')}>
        <svg
          className="report-plot detailed-plot"
          role="img"
          aria-label={
            title +
            ': ' +
            series.map((line) => line.label + ' ' + line.values.join(', ')).join('; ')
          }
          viewBox="0 0 622 188"
        >
          <defs>
            {series.map(
              (line, i) =>
                line.pattern && (
                  <pattern
                    id={`${id}-${i}`}
                    key={line.label}
                    width="5"
                    height="5"
                    patternUnits="userSpaceOnUse"
                  >
                    <rect width="5" height="5" fill={line.color} fillOpacity=".22" />
                    {line.pattern === 'stripe' ? (
                      <path d="M-1 1L1 -1M0 5L5 0M4 6L6 4" stroke={line.color} strokeWidth="1" />
                    ) : (
                      <circle cx="2.5" cy="2.5" r="1" fill={line.color} />
                    )}
                  </pattern>
                ),
            )}
          </defs>
          {Array.from({ length: ticks + 1 }, (_, i) => (
            <g key={i}>
              <line
                x1={left}
                x2={right}
                y1={y(i * step)}
                y2={y(i * step)}
                stroke={i ? '#e3e8ef' : '#a3b1c2'}
              />
              <text x={left - 9} y={y(i * step) + 4} textAnchor="end">
                {format(i * step)}
              </text>
            </g>
          ))}
          <line x1={left} x2={left} y1={top} y2={bottom} stroke="#a3b1c2" />
          {labels.map(
            (label, i) =>
              ((i % labelEvery === 0 && i <= labels.length - labelEvery) ||
                i === labels.length - 1) && (
                <text key={i} x={x(i)} y="179" textAnchor="middle">
                  {label}
                </text>
              ),
          )}
          {series.map((line, k) =>
            bars ? (
              <g key={line.label}>
                {line.values.map((v, i) => {
                  const base = stacked ? sum(series.slice(0, k).map((s) => s.values[i] ?? 0)) : 0
                  const px = x(i) + (stacked ? -0.5 : k - (series.length - 1) / 2 - 0.5) * barWidth
                  return (
                    <g key={i}>
                      <rect
                        x={px}
                        y={y(v + base)}
                        width={barWidth}
                        height={y(base) - y(v + base)}
                        fill={line.pattern ? `url(#${id}-${k})` : line.color}
                      >
                        <title>
                          {labels[i]} · {line.label}: {v}
                        </title>
                      </rect>
                      {!stacked && v > 0 && (
                        <text
                          className="plot-value"
                          x={px + barWidth / 2}
                          y={y(v) - 6}
                          textAnchor="middle"
                        >
                          {format(v)}
                        </text>
                      )}
                    </g>
                  )
                })}
              </g>
            ) : (
              <g key={line.label}>
                {legend === 'header' && k === 0 && line.values.length > 1 && (
                  <polygon
                    fill={line.color}
                    opacity=".13"
                    points={`${x(0)},${bottom} ${line.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} ${x(line.values.length - 1)},${bottom}`}
                  />
                )}
                <polyline
                  fill="none"
                  stroke={line.color}
                  strokeWidth="2.3"
                  strokeLinejoin="round"
                  strokeDasharray={k === 2 ? '2 3' : line.dashed ? '6 4' : undefined}
                  points={line.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
                />
                {line.values.map((v, i) =>
                  legend === 'header' && line.values.length > 1 ? null : k === 1 ? (
                    <rect key={i} x={x(i) - 3} y={y(v) - 3} width="6" height="6" fill={line.color}>
                      <title>
                        {labels[i]} · {v}
                      </title>
                    </rect>
                  ) : (
                    <circle key={i} cx={x(i)} cy={y(v)} r="3.4" fill={line.color}>
                      <title>
                        {labels[i]} · {v}
                      </title>
                    </circle>
                  ),
                )}
              </g>
            ),
          )}
          {stacked &&
            totals.map(
              (v, i) =>
                v > 0 && (
                  <text key={i} className="plot-value" x={x(i)} y={y(v) - 6} textAnchor="middle">
                    {format(v)}
                  </text>
                ),
            )}
        </svg>
        {legend === 'side' && key}
      </div>
      {legend === 'footer' && key}
    </section>
  )
}

export function Funnel({
  title,
  rows,
  tapered = false,
}: {
  title: string
  rows: [string, number][]
  tapered?: boolean
}) {
  const max = Math.max(0, ...rows.map((row) => row[1]))
  return (
    <section className={'panel report-card detailed-funnel ' + (tapered ? 'tapered-funnel' : '')}>
      <h2>{title}</h2>
      <p>
        {tapered
          ? 'Current outreach stages in the selected period'
          : 'Lead flow for the selected period'}
      </p>
      {rows.map(([label, value], i) => {
        const share = max ? value / max : 0
        const color = ['#00855f', '#24a87e', '#5ac5a2', '#b3ead6'][i % 4]
        const span = share * 300
        return (
          <div className="funnel-detail" key={label}>
            <span>{label}</span>
            <div className="funnel-track">
              <svg viewBox="0 0 300 34" preserveAspectRatio="none" aria-hidden="true">
                {tapered ? (
                  <polygon
                    points={`${(300 - span) / 2},0 ${(300 + span) / 2},0 ${(300 + span) / 2 - span * 0.05},34 ${(300 - span) / 2 + span * 0.05},34`}
                    fill={color}
                  />
                ) : (
                  <rect width={span} height="34" rx="4" fill={color} />
                )}
              </svg>
              <strong className={share > 0.82 ? 'inside-stage' : ''}>
                {format(value)}
                {tapered && max > 0 && ` (${(100 * share).toFixed(1)}%)`}
              </strong>
            </div>
            {!tapered && <small>{max ? (100 * share).toFixed(1) + '%' : '—'}</small>}
          </div>
        )
      })}
    </section>
  )
}
