import { createCipheriv, randomBytes } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { workspaceId } from '../users/user.controller.js'
import { getWorkspace, saveWorkspace, workspaceDatabase as db } from '../users/user.repository.js'
import { attributedEmail } from '../discovery/contact.js'
import { hunterConnection, hunterKeyFor, readHunterKey } from './hunter.js'
import { limited } from '../discovery/public-page.js'

const base = 'https://api.hunter.io/v2/'
class LookupError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    public stopBatch = false,
  ) {
    super(message)
  }
}

export function researchEmailRoutes(app: FastifyInstance, request: typeof fetch = fetch) {
  const save = db.prepare(
    'INSERT INTO research_email_connections VALUES (?,?) ON CONFLICT(workspace) DO UPDATE SET credential=excluded.credential',
  )
  const remove = db.prepare('DELETE FROM research_email_connections WHERE workspace=?')

  const call = (url: URL, key: string, deadline?: AbortSignal) =>
    request(url, {
      headers: { Accept: 'application/json', 'X-API-KEY': key },
      redirect: 'error',
      signal: deadline
        ? AbortSignal.any([deadline, AbortSignal.timeout(13000)])
        : AbortSignal.timeout(13000),
    })

  app.get('/api/research/email-connection', (req, reply) => ({
    provider: hunterConnection(workspaceId(req, reply)) ? 'Hunter' : null,
  }))
  app.delete('/api/research/email-connection', (req, reply) => {
    remove.run(workspaceId(req, reply))
    return { provider: null }
  })
  app.post('/api/research/email-connection', async (req, reply) => {
    const workspace = workspaceId(req, reply)
    const { key } = (req.body ?? {}) as Record<string, unknown>
    if (typeof key !== 'string' || !/^[\x21-\x7e]{1,256}$/.test(key))
      return reply.code(400).send({ message: 'Enter a Hunter API key.' })
    const secret = process.env.BRIEFAVANE_SESSION_KEY
    if (!secret) return reply.code(503).send({ message: 'Workspace secret unavailable.' })
    try {
      const response = await call(new URL('account', base), key)
      await response.body?.cancel()
      if (response.status === 401)
        return reply.code(400).send({ message: 'Hunter rejected the API key.' })
      if (!response.ok)
        return reply.code(502).send({ message: 'Could not check the Hunter account.' })
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', hunterKeyFor(workspace, secret), iv)
      const encrypted = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()])
      save.run(workspace, Buffer.concat([iv, cipher.getAuthTag(), encrypted]))
      return { provider: 'Hunter' }
    } catch {
      return reply.code(502).send({ message: 'Could not connect to Hunter.' })
    }
  })

  const activeLookups = new Set<string>()
  const findLead = (workspace: ReturnType<typeof getWorkspace>, id: string) =>
    workspace.leads.find((item) => item.id === id)?.snapshot ??
    workspace.liveResults?.find((item) => item.id === id) ??
    workspace.emailCandidates?.find((item) => item.id === id) ??
    Object.values(workspace.watchResults ?? {})
      .find((result) => result.rows.some((row) => row.id === id))
      ?.rows.find((row) => row.id === id)

  async function lookup(
    workspace: string,
    input: Record<string, unknown>,
    onAttempt = () => {},
    deadline?: AbortSignal,
  ) {
    const leadId = typeof input.leadId === 'string' ? input.leadId : undefined
    const lead = leadId ? findLead(getWorkspace(workspace), leadId) : undefined
    if (input.leadId !== undefined && (!leadId || !lead?.employerDomain))
      throw new LookupError(404, 'This named employer lead is unavailable.')
    const suppliedName = lead?.name ?? input.name
    const suppliedDomain = lead?.employerDomain ?? input.domain
    const name = typeof suppliedName === 'string' ? suppliedName.trim().replace(/\s+/g, ' ') : ''
    const domain =
      typeof suppliedDomain === 'string'
        ? suppliedDomain
            .trim()
            .toLowerCase()
            .replace(/^www\./, '')
        : ''
    if (
      name.length > 120 ||
      !/^\p{L}[\p{L}\p{M}.'’-]*(?: \p{L}[\p{L}\p{M}.'’-]*)+$/u.test(name) ||
      domain.length > 253 ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)
    )
      throw new LookupError(400, 'Enter a full name and an employer domain.')
    const secret = process.env.BRIEFAVANE_SESSION_KEY
    const connection = hunterConnection(workspace)
    if (!secret || !connection)
      throw new LookupError(409, 'Connect Hunter to this workspace first.', true)
    const activeKey = leadId && JSON.stringify([workspace, leadId])
    if (lead?.email) return { status: 'existing', lead, lookups: 0 }
    if (activeKey && activeLookups.has(activeKey))
      throw new LookupError(409, 'A lookup for this lead is already running.')
    if (activeKey) activeLookups.add(activeKey)
    try {
      const key = readHunterKey(workspace)
      if (!key) throw new LookupError(409, 'Connect Hunter to this workspace first.', true)
      const url = new URL('email-finder', base)
      url.search = new URLSearchParams({ domain, full_name: name }).toString()
      deadline?.throwIfAborted()
      onAttempt()
      const response = await call(url, key, deadline)
      const receipt = { provider: 'Hunter', lookups: 1, name, domain }
      if (!response.ok) {
        await response.body?.cancel()
        if (response.status === 404) return { ...receipt, status: 'not_found' }
        if ([403, 429].includes(response.status))
          throw new LookupError(429, 'Hunter usage limit reached.', true)
        if (response.status === 401)
          throw new LookupError(409, 'Reconnect Hunter in this workspace.', true)
        throw new LookupError(502, 'Hunter could not complete the lookup.', true)
      }
      const { data } = JSON.parse(await limited(response, 128000))
      if (!data?.email) return { ...receipt, status: 'not_found' }
      const identity = (value: string) =>
        value
          .normalize('NFKD')
          .replace(/\p{M}/gu, '')
          .toLowerCase()
          .replace(/[^\p{L}]+/gu, ' ')
          .trim()
      const matchedName =
        typeof data.first_name === 'string' &&
        typeof data.last_name === 'string' &&
        identity(data.first_name + ' ' + data.last_name) === identity(name)
      const email = typeof data.email === 'string' ? data.email.toLowerCase() : ''
      if (
        data.verification?.status !== 'valid' ||
        data.accept_all === true ||
        !matchedName ||
        email.split('@')[1] !== domain ||
        attributedEmail(name, email) !== email
      ) {
        const status =
          data.verification?.status === 'accept_all' || data.accept_all === true
            ? 'accept_all'
            : 'unconfirmed'
        return { ...receipt, status }
      }
      const provenance = ['found', 'previously_found', 'inferred'].includes(data.provenance)
        ? data.provenance
        : 'unknown'
      const checked = new Date().toISOString()
      const result = { ...receipt, status: 'valid', email, provenance, checked }
      if (!leadId) return result

      const state = getWorkspace(workspace)
      const current = findLead(state, leadId)
      if (
        !current ||
        current.name !== lead?.name ||
        current.employerDomain !== lead?.employerDomain
      )
        return { ...result, status: 'stale', email: undefined }
      if (current.email) return { ...receipt, status: 'existing', lead: current }
      const workEmail = { provider: 'Hunter' as const, checked, provenance }
      const update = (row: typeof current) =>
        row.id === leadId &&
        row.name === current.name &&
        row.employerDomain === current.employerDomain &&
        !row.email
          ? { ...row, email, workEmail }
          : row
      state.liveResults = state.liveResults?.map(update)
      state.emailCandidates = state.emailCandidates?.map(update)
      for (const result of Object.values(state.watchResults ?? {}))
        result.rows = result.rows.map(update)
      const saved = state.leads.find((item) => item.id === leadId)
      if (saved?.snapshot) saved.snapshot = update(saved.snapshot)
      saveWorkspace(workspace, state)
      return { ...result, lead: update(current) }
    } catch (error) {
      if (error instanceof LookupError) throw error
      throw new LookupError(
        502,
        'Hunter lookup unavailable. Check the provider dashboard before retrying.',
        true,
      )
    } finally {
      if (activeKey) activeLookups.delete(activeKey)
    }
  }

  app.post('/api/research/work-email', async (req, reply) => {
    const workspace = workspaceId(req, reply)
    const input = (req.body ?? {}) as Record<string, unknown>
    if (input.maxLookups !== 1)
      return reply
        .code(400)
        .send({ message: 'Confirm one Hunter lookup, which can use provider credits.' })
    return lookup(workspace, input)
  })

  const activeBatches = new Set<string>()
  app.post('/api/research/work-email/batch', async (req, reply) => {
    const workspace = workspaceId(req, reply)
    const { leadIds, maxLookups } = (req.body ?? {}) as Record<string, unknown>
    if (
      !Array.isArray(leadIds) ||
      leadIds.length < 1 ||
      leadIds.length > 20 ||
      !leadIds.every(
        (id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 160,
      ) ||
      new Set(leadIds).size !== leadIds.length ||
      typeof maxLookups !== 'number' ||
      !Number.isInteger(maxLookups) ||
      maxLookups < 1 ||
      maxLookups > leadIds.length
    )
      return reply
        .code(400)
        .send({ message: 'Select up to 20 distinct results and confirm a lookup limit.' })

    const state = getWorkspace(workspace)
    if (leadIds.some((id) => !findLead(state, id)?.employerDomain))
      return reply
        .code(404)
        .send({ message: 'One or more selected named employer leads are unavailable.' })
    if (!hunterConnection(workspace) || !process.env.BRIEFAVANE_SESSION_KEY)
      return reply.code(409).send({ message: 'Connect Hunter to this workspace first.' })
    if (activeBatches.has(workspace))
      return reply.code(409).send({ message: 'A work-email batch is already running.' })

    activeBatches.add(workspace)
    const deadline = AbortSignal.timeout(40000)
    const outcomes = []
    let attempted = 0
    let stopped: string | undefined
    try {
      for (const id of leadIds) {
        if (attempted >= maxLookups || deadline.aborted || stopped) break
        try {
          const result = await lookup(
            workspace,
            { leadId: id },
            () => {
              attempted++
            },
            deadline,
          )
          outcomes.push({
            id,
            status: result.status,
            ...('lead' in result && { lead: result.lead }),
          })
        } catch (error) {
          if (!(error instanceof LookupError)) throw error
          outcomes.push({ id, status: 'unavailable' })
          if (error.stopBatch) stopped = error.message
        }
      }
      if (!stopped && deadline.aborted) stopped = 'This batch reached its time limit.'
      return { attempted, outcomes, remaining: leadIds.length - outcomes.length, stopped }
    } finally {
      activeBatches.delete(workspace)
    }
  })
}
