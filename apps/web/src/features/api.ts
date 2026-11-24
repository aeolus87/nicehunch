import type { Goal } from '@briefavane/core'
export type Lead = {
  id: string
  name: string
  market: string
  kind: string
  address: string
  phone?: string
  email?: string
  source: string
  directory?: string
  signal: string
  checked: string
  status?: string
  notes?: string
  savedAt?: string
  statusAt?: string
}
export type Search = {
  mode?: 'live' | 'catalog'
  scope?: string
  cached?: boolean
  attempted?: number
  unavailable?: number
  checkedAt?: string
  listedWebsites?: number
  criteria: { market: string; category: string; contact: string }
  screened: number
  rows: Lead[]
  warnings: string[]
}
export type Run = {
  id: string
  prompt: string
  date: string
  screened: number
  matched: number
  market?: string
  category?: string
  contacts?: number
  contactIds?: string[]
}
export type Watch = {
  mode?: 'live' | 'catalog'
  id: string
  prompt: string
  date: string
  leadIds: string[]
  newCount: number
}
export type Workspace = {
  goal?: Goal
  searches: Run[]
  watchlists: Watch[]
  usageEvents?: { date: string; source: 'MCP' | 'Watchlists'; label: string; results: number }[]
}
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch('/api/' + path, {
    method,
    headers: body
      ? { 'Content-Type': 'application/json', 'X-Briefavane': '1' }
      : method !== 'GET'
        ? { 'X-Briefavane': '1' }
        : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.message || 'That action could not be completed.')
  }
  return response.json() as Promise<T>
}
export function downloadLeads(rows: Lead[]) {
  const field = (s = '') =>
    '"' + (/^[\s\0]*[=+\-@]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"'
  const content = [
    [
      'Business',
      'Market',
      'Category',
      'Phone',
      'Email',
      'Source',
      'Status',
      'Source date',
      'Directory source',
    ],
    ...rows.map((l) => [
      l.name,
      l.market,
      l.kind,
      l.phone,
      l.email,
      l.source,
      l.status,
      l.checked,
      l.directory,
    ]),
  ]
    .map((row) => row.map(field).join(','))
    .join('\r\n')
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'briefavane-leads.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
