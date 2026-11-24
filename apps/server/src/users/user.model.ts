import type { Goal } from '@briefavane/core'
import type { Lead } from '../leads/lead.model.js'
export type UsageEvent = {
  date: string
  source: 'MCP' | 'Watchlists'
  label: string
  results: number
}
export type WorkspaceState = {
  goal?: Goal
  liveResults?: Lead[]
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
    mode?: 'live' | 'catalog'
    id: string
    prompt: string
    date: string
    leadIds: string[]
    newCount: number
  }[]
}
