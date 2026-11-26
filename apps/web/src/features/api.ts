import { linkedinPersonUrl, type EmailTemplate } from '@briefavane/core'
import type { SocialProfile } from '@briefavane/core'
import type { Goal } from '@briefavane/core'
export type Lead = {
  id: string
  name: string
  market: string
  kind: string
  address: string
  phoneSource?: string
  phone?: string
  email?: string
  employerDomain?: string
  workEmail?: { provider: 'Hunter'; checked: string; provenance: string }
  source: string
  socials?: SocialProfile[]
  implantSource?: string
  officer?: { name: string; role: string; source?: string }
  tender?: { title: string; deadlineLocal: string; timeZone: string; reference?: string }
  forumRequest?: { title: string; postedAt: string; forum: string; author: string }
  vacancy?: { title: string; location: string; url: string; postedAt?: string }
  professionalProfile?: { employerDomain: string; url: string; source?: string; checked?: string }
  organizationSource?: string
  directory?: string
  signal: string
  checked: string
  status?: string
  notes?: string
  savedAt?: string
  statusAt?: string
}
export type Search = {
  watchId?: string
  watchDate?: string
  freshIds?: string[]
  watchlistReady?: boolean
  profileChecks?: { attempted: number; unavailable: number; matched: number }
  websiteChecks?: {
    attempted: number
    readError: number
    noMatchingEmail: number
    unavailableMailDomain: number
  }
  sources?: { title: string; url: string; description: string }[]
  autoSaved?: boolean
  mode?: 'live' | 'catalog' | 'website-sales' | 'web'
  scope?: string
  cached?: boolean
  expandedBrief?: string
  emailCandidates?: Lead[]
  canExpandCompanies?: string
  requested?: number
  service?: string
  attempted?: number
  unavailable?: number
  checkedAt?: string
  missingWebsites?: number
  recoveredWebsites?: number
  reviews?: { name: string; presence: string; source: string }[]
  checked?: string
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
  mode?: 'live' | 'catalog' | 'website-sales' | 'web'
  id: string
  prompt: string
  date: string
  leadIds: string[]
  sourceKind?: 'announcements' | 'posts'
  discussions?: { id: string; url: string; title: string; description: string; fresh: boolean }[]
  newCount: number
}
export type Workspace = {
  targetRun?: { id: string }
  templates?: EmailTemplate[]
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
  if (response.status === 401 && !path.startsWith('auth/'))
    window.dispatchEvent(new Event('workspace-signin'))
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.message || 'That action could not be completed.')
  }
  return response.json() as Promise<T>
}
export function personProfileUrl(lead: Lead) {
  const url = lead.professionalProfile?.url ?? (lead.id.startsWith('profile-') ? lead.source : '')
  return linkedinPersonUrl(url)
}

export function leadsCsv(rows: Lead[]) {
  const field = (s = '') =>
    '"' + (/^[\s\0]*[=+\-@]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"'
  return [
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
      'Dental implant listing source',
      'Named representative',
      'Representative role',
      'Organization evidence',
      'Job title',
      'Job location',
      'Job posting',
      'Tender title',
      'Bid deadline',
      'Deadline timezone',
      'Bid reference',
      'Employer domain',
      'Professional profile',
      'Buyer request',
      'Forum',
      'Post author',
      'Posted at',
      'Facebook',
      'Instagram',
      'LinkedIn company',
      'Bluesky',
      'Professional profile source',
      'Phone source',
      'Representative source',
      'Work email verification provider',
      'Work email verified at',
      'Work email provenance',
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
      l.implantSource,
      l.officer?.name,
      l.officer?.role,
      l.organizationSource,
      l.vacancy?.title,
      l.vacancy?.location,
      l.vacancy?.url,
      l.tender?.title,
      l.tender?.deadlineLocal,
      l.tender?.timeZone,
      l.tender?.reference,
      l.employerDomain || l.professionalProfile?.employerDomain,
      personProfileUrl(l),
      l.forumRequest?.title,
      l.forumRequest?.forum,
      l.forumRequest?.author,
      l.forumRequest?.postedAt,
      ...(['Facebook', 'Instagram', 'LinkedIn', 'Bluesky'] as const).map((platform) =>
        l.socials
          ?.filter((s) => s.platform === platform)
          .map((s) => s.url)
          .join(' '),
      ),
      personProfileUrl(l) ? l.professionalProfile?.source || l.source : undefined,
      l.phoneSource,
      l.officer?.source,
      l.email ? l.workEmail?.provider : undefined,
      l.email ? l.workEmail?.checked : undefined,
      l.email ? l.workEmail?.provenance : undefined,
    ]),
  ]
    .map((row) => row.map(field).join(','))
    .join('\r\n')
}
export function downloadLeads(rows: Lead[]) {
  const url = URL.createObjectURL(new Blob([leadsCsv(rows)], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'nicehunch-leads.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
