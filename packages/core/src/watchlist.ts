export const sydneyBrief =
  'Sydney dental clinics with no standalone website found and both a public email and phone'
export type ClinicRunReport = {
  scope: string
  checked: string
  reviews: { name: string; suburb: string; presence: string; source: string }[]
}

export function clinicOutcome(reason: string) {
  // Older saved reviews used full evidence sentences as their outcome.
  if (/^Practice website found\b/i.test(reason)) return 'Practice website found'
  if (/^Website listed\b/i.test(reason)) return 'Listed website'
  if (/^Possible practice website\b/i.test(reason)) return 'Possible practice website'
  if (/^No public email verified\b/i.test(reason)) return 'Missing public email'
  if (/^Phone conflict\b/i.test(reason)) return 'Conflicting phone evidence'
  return reason
}

export type MondayWatch = {
  templateId: string
  enabled: boolean
  nextRun: string
  breakdown?: ClinicRunReport
  retryReport?: ClinicRunReport
  retryQueue?: { pending: number; exhausted: number; due?: string }
  nextAreas?: string[]
  lastResult: string
}
export type ReviewDraft = {
  leadId: string
  name: string
  email: string
  subject: string
  body: string
  source: string
  created: string
  reviewed: boolean
}
export type WatchReview = { schedule: MondayWatch | null; drafts: ReviewDraft[] }

export const watchMarkets = ['Sydney', 'Melbourne', 'Manchester', 'Manila'] as const
export const watchTargets = [
  'Dental clinics',
  'Plumbers',
  'Cafés',
  'Restaurants',
  'Hairdressers',
  'Hotels',
  'Pubs',
] as const
export const watchContacts = ['Any', 'Email', 'Phone', 'Email and phone'] as const
export type DirectoryBrief = {
  market: (typeof watchMarkets)[number]
  target: (typeof watchTargets)[number]
  contact: (typeof watchContacts)[number]
  noSite?: boolean
  templateId?: string
  weekly: boolean
}
export type DirectoryWatch = DirectoryBrief & {
  id: string
  result: string
  due: string
  outcomes?: { name: string; reason: string; source: string }[]
}
