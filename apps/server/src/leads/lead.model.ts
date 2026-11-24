export type Lead = {
  id: string
  name: string
  market: string
  kind: string
  address: string
  phone?: string
  email?: string
  signal: string
  source: string
  directory?: string
  checked: string
}

export const statuses = ['Shortlisted', 'Contacted', 'Replied', 'Opportunity', 'Dismissed'] as const
export type Status = (typeof statuses)[number]
