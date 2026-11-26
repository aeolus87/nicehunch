import type { EmailTemplate } from '@briefavane/core'
import type { Goal } from '@briefavane/core'
import type { Lead } from '../leads/lead.model.js'
export type UsageEvent = {
  date: string
  source: 'MCP' | 'Watchlists'
  label: string
  results: number
}
import type { TargetRun } from '../leads/target.routes.js'
export type WorkspaceState = {
  targetRun?: TargetRun
  templates?: EmailTemplate[]
  eitherContactBatch?: { cursor: number; seen: string[] }
  websiteBatch?: { cursor: number; seen: string[] }
  goal?: Goal
  watchResults?: Record<string, { rows: Lead[]; freshIds: string[] }>
  liveResults?: Lead[]
  emailCandidates?: Lead[]
  usageEvents?: UsageEvent[]
  searches: {
    id: string
    prompt: string
    date: string
    screened: number
    matched: number
    market?: string
    category?: string
    contacts?: number
    contactIds?: string[]
  }[]
  leads: {
    snapshot?: Lead
    id: string
    status: string
    notes: string
    savedAt?: string
    statusAt?: string
  }[]
  watchlists: {
    mode?: 'live' | 'catalog' | 'website-sales' | 'web'
    id: string
    prompt: string
    date: string
    leadIds: string[]
    sourceKind?: 'announcements' | 'posts'
    discussions?: { id: string; url: string; title: string; description: string; fresh: boolean }[]
    seenIds?: string[]
    newCount: number
  }[]
}
