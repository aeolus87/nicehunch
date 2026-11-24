import type { FastifyInstance } from 'fastify'
import { randomUUID } from 'node:crypto'
import { workspaceId } from '../users/user.controller.js'
import { getWorkspace, saveWorkspace } from '../users/user.repository.js'
import { inventory, search } from '../searches/search.services.js'
import { isPilot, supportedPilot, liveSearch } from '../discovery/live-search.js'
import type { WorkspaceState } from '../users/user.model.js'
import { statuses, type Status } from './lead.model.js'

async function execute(prompt: string, mode?: unknown) {
  if (mode !== undefined && mode !== 'catalog' && mode !== 'live')
    throw Object.assign(Error('Unknown search mode.'), { statusCode: 400 })
  if (mode === 'live' || (mode !== 'catalog' && isPilot(prompt))) {
    if (!supportedPilot(prompt))
      throw Object.assign(
        Error(
          'Live pilot supports Sydney dental clinics with a published email. Remove additional requirements or select catalog search.',
        ),
        { statusCode: 400 },
      )
    try {
      return await liveSearch(prompt)
    } catch {
      throw Object.assign(
        Error('Live directory unavailable. Retry later or explicitly select catalog search.'),
        { statusCode: 503 },
      )
    }
  }
  return { ...search(prompt), mode: 'catalog' as const }
}
function remember(state: WorkspaceState, result: Awaited<ReturnType<typeof execute>>) {
  if (result.mode === 'live') {
    const ids = new Set(result.rows.map((r) => r.id))
    state.liveResults = [
      ...result.rows,
      ...(state.liveResults ?? []).filter((r) => !ids.has(r.id)),
    ].slice(0, 300)
  }
}
export function leadRoutes(app: FastifyInstance) {
  app.post('/api/search', async (req, reply) => {
    const { prompt, mode } = (req.body ?? {}) as { prompt?: string; mode?: unknown }
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 600)
      return reply.code(400).send({ message: 'Enter a search of 1–600 characters.' })
    const id = workspaceId(req, reply)
    const result = await execute(prompt, mode)
    const state = getWorkspace(id)
    remember(state, result)
    state.searches.unshift({
      id: randomUUID(),
      prompt,
      date: new Date().toISOString(),
      screened: result.screened,
      matched: result.rows.length,
      market: result.criteria.market,
      category: result.criteria.category,
      contacts: result.rows.filter((row) => row.phone || row.email).length,
      contactIds: result.rows.filter((row) => row.phone || row.email).map((row) => row.id),
    })
    state.searches = state.searches.slice(0, 50)
    saveWorkspace(id, state)
    return result
  })
  app.get('/api/leads', (req, reply) =>
    getWorkspace(workspaceId(req, reply)).leads.flatMap((item) => {
      const lead = item.snapshot ?? inventory.get(item.id)
      return lead ? [{ ...lead, ...item }] : []
    }),
  )
  app.post('/api/leads', (req, reply) => {
    const { ids } = (req.body ?? {}) as { ids?: unknown }
    const id = workspaceId(req, reply)
    const state = getWorkspace(id)
    const snapshots = new Map((state.liveResults ?? []).map((r) => [r.id, r]))
    if (
      !Array.isArray(ids) ||
      ids.length > 100 ||
      ids.some(
        (id) =>
          typeof id !== 'string' ||
          (!inventory.has(id) && !snapshots.has(id) && !state.leads.some((l) => l.id === id)),
      )
    )
      return reply.code(400).send({ message: 'Invalid shortlist.' })
    const known = new Set(state.leads.map((lead) => lead.id))
    for (const lead of new Set<string>(ids))
      if (!known.has(lead))
        state.leads.unshift({
          id: lead,
          snapshot: snapshots.get(lead),
          status: 'Shortlisted',
          notes: '',
          savedAt: new Date().toISOString(),
        })
    if (state.leads.length > 500)
      return reply.code(400).send({ message: 'Workspace shortlist limit reached.' })
    saveWorkspace(id, state)
    return { saved: state.leads.length }
  })
  app.patch('/api/leads/:id', (req, reply) => {
    const id = workspaceId(req, reply)
    const state = getWorkspace(id)
    const lead = state.leads.find((item) => item.id === (req.params as { id: string }).id)
    if (!lead) return reply.code(404).send()
    const { status, notes } = (req.body ?? {}) as { status?: Status; notes?: string }
    if (status !== undefined && !statuses.includes(status))
      return reply.code(400).send({ message: 'Invalid status.' })
    if (notes !== undefined && (typeof notes !== 'string' || notes.length > 2000))
      return reply.code(400).send({ message: 'Invalid note.' })
    if (status !== undefined && status !== lead.status) {
      lead.status = status
      lead.statusAt = new Date().toISOString()
    }
    if (notes !== undefined) lead.notes = notes
    saveWorkspace(id, state)
    return lead
  })
  app.post('/api/watchlists', async (req, reply) => {
    const id = workspaceId(req, reply)
    const state = getWorkspace(id)
    const { prompt, watchId, mode } = (req.body ?? {}) as {
      prompt?: string
      watchId?: string
      mode?: unknown
    }
    const previous = state.watchlists.find((item) => item.id === watchId)
    if (
      !previous &&
      (typeof prompt !== 'string' ||
        !prompt.trim() ||
        prompt.length > 600 ||
        state.watchlists.length >= 20)
    )
      return reply.code(400).send({ message: 'Invalid watchlist or workspace limit reached.' })
    const query = previous?.prompt ?? prompt!
    const result = await execute(query, previous ? (previous.mode ?? 'catalog') : mode)
    if (
      previous &&
      result.mode === 'live' &&
      (result.unavailable > 0 ||
        result.attempted < result.listedWebsites ||
        result.scope.includes('partial'))
    )
      return reply
        .code(503)
        .send({ message: 'Live check was partial. Watchlist was not replaced.' })
    const latest = getWorkspace(id)
    if (!previous && latest.watchlists.length >= 20)
      return reply.code(400).send({ message: 'Workspace watchlist limit reached.' })
    remember(latest, result)
    if (result.warnings.length) return reply.code(400).send({ message: result.warnings.join(' ') })
    const leadIds = result.rows.map((lead) => lead.id)
    const next = {
      id: previous?.id ?? randomUUID(),
      mode: result.mode,
      prompt: query,
      date: new Date().toISOString(),
      leadIds,
      newCount: leadIds.filter((id) => !previous?.leadIds.includes(id)).length,
    }
    latest.watchlists = [next, ...latest.watchlists.filter((item) => item.id !== next.id)]
    latest.usageEvents = [
      {
        date: next.date,
        source: 'Watchlists' as const,
        label: next.prompt,
        results: next.leadIds.length,
      },
      ...(latest.usageEvents ?? []),
    ].slice(0, 200)
    saveWorkspace(id, latest)
    return next
  })
}
