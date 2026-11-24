import type { Lead, Run } from './api'
const day = 86400000
export const within = (date: string | undefined, days: number, offset = 0) => {
  if (!date) return false
  const age = Date.now() - Date.parse(date)
  return age >= offset * day && age < (days + offset) * day
}
export const total = (runs: Run[], field: 'screened' | 'matched' | 'contacts') =>
  runs.reduce((sum, run) => sum + (run[field] ?? 0), 0)
export const countStage = (leads: Lead[], status: string) =>
  leads.filter((lead) => lead.status === status).length
export const percent = (n: number, d: number) => (d ? ((100 * n) / d).toFixed(1) + '%' : '—')
export function periods<T>(
  rows: T[],
  date: (row: T) => string | undefined,
  weight: (row: T) => number,
  days: number,
  count = 4,
) {
  const step = days / count
  const indexes = Array.from({ length: count }, (_, i) => count - 1 - i)
  return {
    labels: indexes.map((i) =>
      new Date(Date.now() - i * step * day).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      }),
    ),
    values: indexes.map((i) =>
      rows
        .filter((row) => within(date(row), step, i * step))
        .reduce((sum, row) => sum + weight(row), 0),
    ),
  }
}
