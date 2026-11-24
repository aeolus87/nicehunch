import { useId, useLayoutEffect, useRef, useState } from 'react'

export const green = '#009e70'
type Series = {
  label: string
  values: number[]
  color: string
  dash?: string
  pattern?: 'dots' | 'stripe'
  group?: number
  detail?: string
}
type Props = {
  title: string
  subtitle?: string
  labels: string[]
  series: Series[]
  step: number
  max: number
  placement: 'top' | 'bottom' | 'side'
  bars?: boolean
  area?: boolean
}
export function Chart({
  title,
  subtitle,
  labels,
  series,
  step,
  max,
  placement,
  bars,
  area,
}: Props) {
  const id = useId(),
    ref = useRef<HTMLDivElement>(null)
  const [[w, h], size] = useState([500, 215])
  useLayoutEffect(() => {
    const el = ref.current!
    const fit = () => size([el.clientWidth, el.clientHeight])
    fit()
    const obs = new ResizeObserver(fit)
    obs.observe(el)
    return () => obs.disconnect()
  }, [])
  const left = max > 9999 ? 54 : max > 999 ? 48 : 36,
    right = w - (bars ? 4 : 18),
    bottom = h - 29,
    top = 18
  const gap = (right - left) / labels.length,
    groups = Math.max(...series.map((s, i) => s.group ?? i)) + 1
  const x = (i: number) =>
    bars ? left + (i + 0.5) * gap : left + ((right - left) * i) / Math.max(1, labels.length - 1)
  const y = (v: number) => bottom - ((bottom - top) * v) / max
  const fmt = (v: number) => v.toLocaleString('en-US')
  const key = (
    <div className={'sample-key ' + placement}>
      {series.map((s, i) => (
        <div key={i}>
          <svg width="25" height="15">
            {bars ? (
              <rect
                x="3"
                width="15"
                height="15"
                rx="2"
                fill={s.pattern ? 'url(#' + id + i + ')' : s.color}
              />
            ) : (
              <>
                <path d="M0 8h25" stroke={s.color} strokeDasharray={s.dash} strokeWidth="2.4" />
                {placement === 'side' && <circle cx="12" cy="8" r="4" fill={s.color} />}
              </>
            )}
          </svg>
          {s.label}
          {s.detail && <b>{s.detail}</b>}
        </div>
      ))}
      {bars && placement === 'side' && (
        <div className="key-total">
          Total <b>32,480</b>
        </div>
      )}
    </div>
  )
  return (
    <section className={'sample-panel sample-chart ' + placement}>
      <header>
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {placement === 'top' && key}
      </header>
      <div className="sample-plot">
        <div ref={ref}>
          <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={title}>
            <defs>
              {series.map((s, i) => (
                <pattern id={id + i} key={i} width="6" height="6" patternUnits="userSpaceOnUse">
                  <rect width="6" height="6" fill={s.color} />
                  {s.pattern === 'dots' ? (
                    <circle cx="3" cy="3" r=".8" fill="#26ae7f" />
                  ) : (
                    <path d="M-1 1L1 -1M0 6L6 0M5 7L7 5" stroke="#29ac80" strokeWidth=".9" />
                  )}
                </pattern>
              ))}
            </defs>
            {Array.from({ length: max / step + 1 }, (_, i) => (
              <g key={i}>
                <line x1={left} x2={right} y1={y(i * step)} y2={y(i * step)} stroke="#dce2e7" />
                <text x={left - 8} y={y(i * step) + 4} textAnchor="end">
                  {fmt(i * step)}
                </text>
              </g>
            ))}
            {labels.map((l, i) => (
              <g key={i}>
                {!bars && !area && (
                  <line x1={x(i)} x2={x(i)} y1={top} y2={bottom} stroke="#e3e8ec" />
                )}
                {(labels.length < 10 || i % 4 === 0) && (
                  <text x={x(i)} y={bottom + 20} textAnchor="middle">
                    {l}
                  </text>
                )}
              </g>
            ))}
            {series.map((s, k) => {
              const pts = s.values.map((v, i) => [x(i), y(v)].join(',')).join(' ')
              if (!bars)
                return (
                  <g key={k}>
                    {area && k === 0 && (
                      <polygon
                        points={`${x(0)},${bottom} ${pts} ${x(labels.length - 1)},${bottom}`}
                        fill="#dff4eb"
                      />
                    )}
                    <polyline
                      fill="none"
                      stroke={s.color}
                      strokeWidth={k ? 2 : 2.6}
                      strokeDasharray={s.dash}
                      points={pts}
                    />
                    {!area &&
                      s.values.map((v, i) =>
                        k === 1 ? (
                          <rect
                            key={i}
                            x={x(i) - 4}
                            y={y(v) - 4}
                            width="8"
                            height="8"
                            fill={s.color}
                          />
                        ) : (
                          <circle key={i} cx={x(i)} cy={y(v)} r="5" fill={s.color} stroke="white" />
                        ),
                      )}
                  </g>
                )
              const g = s.group ?? k,
                width = (gap * 0.78) / groups
              return (
                <g key={k}>
                  {s.values.map((v, i) => {
                    const base = series
                        .slice(0, k)
                        .reduce((t, a, j) => t + ((a.group ?? j) === g ? a.values[i] : 0), 0),
                      end = base + v,
                      px = x(i) - (width * groups) / 2 + width * g
                    return (
                      <g key={i}>
                        <rect
                          x={px}
                          width={width - 0.7}
                          y={y(end)}
                          height={y(base) - y(end)}
                          fill={s.pattern ? 'url(#' + id + k + ')' : s.color}
                        >
                          <title>{labeled(s.label, labels[i], v)}</title>
                        </rect>
                        {!series.slice(k + 1).some((a, j) => (a.group ?? k + j + 1) === g) && (
                          <text
                            className="bar-label"
                            x={px + width / 2}
                            y={y(end) - 7}
                            textAnchor="middle"
                          >
                            {fmt(end)}
                          </text>
                        )}
                      </g>
                    )
                  })}
                </g>
              )
            })}
          </svg>
        </div>
        {placement === 'side' && key}
      </div>
      {placement === 'bottom' && key}
    </section>
  )
}
function labeled(series: string, label: string, value: number) {
  return series + ' · ' + label + ' · ' + value
}
