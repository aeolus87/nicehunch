import type { SocialProfile } from '@briefavane/core'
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
  signal: string
  source: string
  socials?: SocialProfile[]
  businessWebsite?: string
  funding?: { round: string; source: string; identitySource?: string }
  websitePresence?: string
  implantSource?: string
  officer?: { name: string; role: string; source?: string }
  tender?: { title: string; deadlineLocal: string; timeZone: string; reference?: string }
  forumRequest?: { title: string; postedAt: string; forum: string; author: string }
  vacancy?: { title: string; location: string; url: string; postedAt?: string }
  professionalProfile?: { employerDomain: string; url: string; source?: string; checked?: string }
  organizationSource?: string
  directory?: string
  checked: string
}

export const statuses = ['Shortlisted', 'Contacted', 'Replied', 'Opportunity', 'Dismissed'] as const
export type Status = (typeof statuses)[number]
