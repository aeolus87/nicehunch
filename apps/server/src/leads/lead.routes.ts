import type { FastifyInstance } from 'fastify'
import { requestedContact, clinicCriteria } from '@briefavane/core'
import { createHash, randomUUID } from 'node:crypto'
import { workspaceId } from '../users/user.controller.js'
import { getWorkspace, saveWorkspace } from '../users/user.repository.js'
import { inventory, search } from '../searches/search.services.js'
import { isPilot, supportedPilot, liveSearch } from '../discovery/live-search.js'
import type { WorkspaceState } from '../users/user.model.js'
import { statuses, type Lead, type Status } from './lead.model.js'

import { hunterConnection, readHunterKey } from '../connections/hunter.js'
import {
  hunterCompanies,
  hunterCompanyPlan,
  rankHunterCompanies,
} from '../discovery/hunter-companies.js'
import { sectorStaff, sectorStaffBrief } from '../discovery/sector-staff.js'
import { researchBrief, searchWeb } from '../discovery/internet.js'
import { freshTargetRows, targetRoutes } from './target.routes.js'
import { freshBatch } from '../discovery/website-batch.js'
import { savedSocials, websiteSales } from '../searches/website-sales.js'

function sourceCollection(category: string) {
  if (category === 'Company Bluesky posts') return 'Bluesky'
  if (category === 'Company announcements') return 'Company announcements'
  if (category === 'Reddit posts') return 'Reddit'
  if (/^Hacker News discussions(?: · past 90 days)?$/.test(category)) return 'Hacker News'
}

async function execute(prompt: string, mode?: unknown, research = researchBrief) {
  if (mode === 'web') return research(prompt, true)
  const networks = ['facebook', 'instagram'].filter((name) => prompt.toLowerCase().includes(name))
  const socialSite =
    networks.length > 0 &&
    /(?:profile|socials?) as (?:their |the |a )?(?:listed )?website/i.test(prompt)
  const reviewedScope = /\bsydney\b/i.test(prompt) && /dent(?:al|ist)/i.test(prompt)
  const supportedSocialBrief =
    socialSite &&
    reviewedScope &&
    !prompt
      .toLowerCase()
      .replace(/[.,!?]/g, ' ')
      .split(/\s+/)
      .some(
        (word) =>
          word &&
          !/^(?:\d+|one|two|three|four|five|ten|twenty|find|show|me|distinct|dental|practices?|clinics?|dentists?|in|greater|sydney|using|a|an|facebook|or|instagram|social|profile|as|their|the|listed|website|with|public|business|phone|telephone|email|exclude|without|no|confirmed|standalone|site|and|keep|unresolved|cases|separate)$/.test(
            word,
          ),
      )
  if (
    mode === 'website-sales' ||
    (mode === undefined &&
      (supportedSocialBrief ||
        clinicCriteria(prompt)?.noSite ||
        (reviewedScope &&
          /^website sales for sydney dental clinics(?: with (?:a public )?(?:phone|email)(?: (?:or|and) (?:phone|email))?)?$/i.test(
            prompt,
          ))))
  ) {
    if (!/sydney/i.test(prompt) || !/dent(?:al|ist)/i.test(prompt))
      throw Object.assign(
        Error('Website sales currently covers the reviewed Sydney dental batch.'),
        { statusCode: 400 },
      )
    const contact = requestedContact(prompt)
    const found = websiteSales(
      contact
        ? ({ both: 'Phone and email', phone: 'Phone', email: 'Email', either: 'Phone or email' }[
            contact
          ] as 'Phone and email' | 'Phone' | 'Email' | 'Phone or email')
        : 'Phone or email',
    )
    if (socialSite)
      found.rows = found.rows.filter((row) =>
        row.socials?.some((s) => networks.includes(s.platform.toLowerCase())),
      )
    return found
  }
  if (mode !== undefined && mode !== 'catalog' && mode !== 'live')
    throw Object.assign(Error('Unknown search mode.'), { statusCode: 400 })
  if (mode === 'live' || (mode !== 'catalog' && isPilot(prompt) && supportedPilot(prompt))) {
    if (!supportedPilot(prompt))
      throw Object.assign(
        Error(
          'Live search supports Sydney dental clinics with a public email. You can also require a phone number or dental implant services.',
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
  const local = search(prompt)
  if (!mode && local.warnings.length) return research(prompt)
  return { ...local, mode: 'catalog' as const }
}
function remember(state: WorkspaceState, result: Awaited<ReturnType<typeof execute>>) {
  if (result.mode !== 'catalog') {
    const prior = new Map(
      [...(state.emailCandidates ?? []), ...(state.liveResults ?? [])].map((row) => [row.id, row]),
    )
    const candidates: Lead[] =
      'emailCandidates' in result && Array.isArray(result.emailCandidates)
        ? result.emailCandidates
        : []
    for (const item of state.leads) {
      if (item.snapshot?.workEmail) prior.set(item.id, item.snapshot)
    }
    for (const row of [...result.rows, ...candidates]) {
      const previous = prior.get(row.id)
      if (
        !row.email &&
        row.employerDomain &&
        previous?.employerDomain === row.employerDomain &&
        previous.name === row.name &&
        previous.email &&
        previous.workEmail
      ) {
        row.email = previous.email
        row.workEmail = previous.workEmail
      }
    }
    const latest = new Map<string, NonNullable<WorkspaceState['liveResults']>[number]>(
      result.rows.map((r) => [r.id, r]),
    )
    for (const { snapshot } of state.leads) {
      if (!snapshot) continue
      const row = latest.get(snapshot.id)
      if (row?.id.startsWith('business-domain-') && row.socials?.length) {
        const updated = new Set(row.socials.map((profile) => profile.platform))
        snapshot.socials = [
          ...(snapshot.socials ?? []).filter((profile) => !updated.has(profile.platform)),
          ...row.socials,
        ]
      }
      if (!snapshot.officer && row?.officer?.source && row.id.startsWith('business-domain-'))
        snapshot.officer = row.officer
      if (
        !snapshot.professionalProfile &&
        row?.professionalProfile &&
        row.name === snapshot.name &&
        row.kind === snapshot.kind
      )
        snapshot.professionalProfile = {
          ...row.professionalProfile,
          source: row.professionalProfile.source || row.source,
          checked: row.professionalProfile.checked || row.checked,
        }
    }
    if (candidates.length || state.emailCandidates?.length) {
      const replaced = new Set([...result.rows, ...candidates].map((row) => row.id))
      state.emailCandidates = [
        ...candidates,
        ...(state.emailCandidates ?? []).filter((row) => !replaced.has(row.id)),
      ].slice(0, 100)
    }
    state.liveResults = [
      ...result.rows,
      ...(state.liveResults ?? []).filter((r) => !latest.has(r.id)),
    ].slice(0, 300)
  }
}
export function leadRoutes(
  app: FastifyInstance,
  research = researchBrief,
  discoverFresh = freshBatch,
) {
  targetRoutes(app)
  app.post('/api/website-sales/batch', async (req, reply) => {
    const id = workspaceId(req, reply),
      before = getWorkspace(id)
    const old = before.eitherContactBatch
    const batch = await discoverFresh(
      old?.cursor ?? 0,
      new Set([...(old?.seen ?? []), ...before.leads.map((l) => l.id)]),
      undefined,
      'either',
    )
    const state = getWorkspace(id)
    const rows = freshTargetRows(
      state,
      batch.rows.filter((l) => l.email || l.phone),
      batch.rows.length,
    )
    const savedIds = new Set(rows.map((row) => row.id))
    const duplicateIds = new Set(
      batch.rows.filter((row) => !savedIds.has(row.id)).map((row) => row.id),
    )
    if (state.leads.length + rows.length > 500)
      return reply.code(400).send({ message: 'Workspace shortlist limit reached.' })
    state.eitherContactBatch = {
      cursor:
        (state.eitherContactBatch?.cursor ?? 0) === (old?.cursor ?? 0)
          ? batch.cursor
          : state.eitherContactBatch!.cursor,
      seen: [...new Set([...(state.eitherContactBatch?.seen ?? []), ...batch.ids])],
    }
    const prompt = 'Fresh Sydney website-sales leads with public email or phone'
    state.leads.unshift(
      ...rows.map((snapshot) => ({
        id: snapshot.id,
        snapshot,
        status: 'Shortlisted',
        notes: '',
        savedAt: batch.checked,
      })),
    )
    state.searches.unshift({
      id: randomUUID(),
      prompt,
      date: batch.checked,
      screened: batch.reviews.length,
      matched: rows.length,
      market: 'Sydney',
      category: 'Dental clinic',
      contacts: rows.length,
      contactIds: rows.map((l) => l.id),
    })
    state.searches = state.searches.slice(0, 50)
    saveWorkspace(id, state)
    return {
      mode: 'website-sales',
      scope: batch.scope,
      checked: batch.checked,
      screened: batch.reviews.length,
      rows: rows.map((lead) => ({ ...lead, status: 'Shortlisted' })),
      reviews: batch.reviews.map((review) =>
        duplicateIds.has(review.id)
          ? { ...review, presence: 'Already saved or duplicate contact' }
          : review,
      ),
      criteria: { market: 'Sydney', category: 'Dental clinic', contact: 'Email or phone' },
      warnings: batch.failed.map((s) => s + ' directory unavailable'),
      autoSaved: true,
    }
  })
  app.post('/api/search', async (req, reply) => {
    const { prompt, mode, companySource } = (req.body ?? {}) as {
      prompt?: string
      mode?: unknown
      companySource?: unknown
    }
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 600)
      return reply.code(400).send({ message: 'Enter a search of 1–600 characters.' })
    const id = workspaceId(req, reply)
    const sector = sectorStaffBrief(prompt)
    const filter = sector && hunterCompanyPlan(sector)
    if (
      companySource !== undefined &&
      (companySource !== 'hunter' || !filter || !sector || mode !== undefined)
    )
      return reply
        .code(400)
        .send({ message: 'Hunter expansion is available for supported company and city briefs.' })
    let key: string | undefined
    if (companySource === 'hunter') {
      try {
        key = readHunterKey(id)
      } catch {
        return reply.code(409).send({ message: 'Reconnect Hunter in this workspace.' })
      }
      if (!key) return reply.code(409).send({ message: 'Connect Hunter to use company discovery.' })
    }
    const hunterKey = key
    const result =
      hunterKey && filter && sector
        ? await sectorStaff(
            {
              ...sector,
              additionalEmployers: async (signal) => {
                const companies = await hunterCompanies(filter, sector.location, hunterKey, signal)
                return rankHunterCompanies(companies, sector.role, hunterKey, signal)
              },
            },
            AbortSignal.timeout(30000),
            searchWeb,
          )
        : await execute(prompt, mode, research)
    const state = getWorkspace(id)
    remember(state, result)
    state.searches.unshift({
      id: randomUUID(),
      prompt,
      date: new Date().toISOString(),
      screened: result.screened,
      matched:
        result.mode === 'web' && sourceCollection(result.criteria.category)
          ? result.sources.length
          : result.rows.length,
      market: result.criteria.market,
      category: result.criteria.category,
      contacts: result.rows.filter((row) => row.phone || row.email).length,
      contactIds: result.rows.filter((row) => row.phone || row.email).map((row) => row.id),
    })
    state.searches = state.searches.slice(0, 50)
    saveWorkspace(id, state)
    return {
      ...result,
      ...(filter &&
        hunterConnection(id) &&
        !key && {
          canExpandCompanies: filter.headquarters_location.include.map((location) =>
            [location.city, location.country].filter(Boolean).join(', '),
          )[0],
        }),
    }
  })
  app.get('/api/leads', (req, reply) =>
    getWorkspace(workspaceId(req, reply)).leads.flatMap((item) => {
      const lead = item.snapshot ?? inventory.get(item.id)
      return lead ? [{ ...lead, ...item, socials: savedSocials(lead) }] : []
    }),
  )
  app.post('/api/leads', (req, reply) => {
    const { ids, watchId, watchDate } = (req.body ?? {}) as {
      ids?: unknown
      watchId?: unknown
      watchDate?: unknown
    }
    const id = workspaceId(req, reply)
    const state = getWorkspace(id)
    const watch = state.watchlists.find((w) => w.id === watchId)
    if (
      watchId !== undefined &&
      (!watch || watch.date !== watchDate || !state.watchResults?.[watch.id])
    )
      return reply
        .code(409)
        .send({ message: 'The watchlist results have changed. Reopen the results to save leads.' })
    const snapshots = new Map(
      (watch
        ? state.watchResults![watch.id].rows
        : [
            ...(state.emailCandidates ?? []).filter((row) => row.email && row.workEmail),
            ...(state.liveResults ?? []),
          ]
      ).map((r) => [r.id, r]),
    )
    if (
      !Array.isArray(ids) ||
      ids.length > 100 ||
      ids.some(
        (id) =>
          typeof id !== 'string' ||
          (watch && !snapshots.has(id)) ||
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
  app.get('/api/watchlists/:id/results', (req, reply) => {
    const state = getWorkspace(workspaceId(req, reply))
    const id = (req.params as { id: string }).id
    const watch = state.watchlists.find((w) => w.id === id)
    if (!watch) return reply.code(404).send({ message: 'Watchlist not found.' })
    const snapshot = state.watchResults?.[id]
    if (!snapshot)
      return reply
        .code(409)
        .send({ message: 'Refresh this watchlist once to capture its results.' })
    return { ...snapshot, watchId: watch.id, watchDate: watch.date }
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
    if (watchId !== undefined && !previous)
      return reply.code(404).send({ message: 'Watchlist not found.' })
    if (
      !previous &&
      (typeof prompt !== 'string' ||
        !prompt.trim() ||
        prompt.length > 600 ||
        state.watchlists.length >= 20)
    )
      return reply.code(400).send({ message: 'Invalid watchlist or workspace limit reached.' })
    const query = previous?.prompt ?? prompt!
    const result = await execute(query, previous ? (previous.mode ?? 'catalog') : mode, research)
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
    const current = previous && latest.watchlists.find((w) => w.id === previous.id)
    if (previous && !current) return reply.code(404).send({ message: 'Watchlist not found.' })
    if (current && previous && current.date !== previous.date) return current
    remember(latest, result)
    const reddit = result.mode === 'web' && result.criteria.category === 'Reddit posts'
    const failures = result.warnings.filter(
      (w) => !reddit || w !== 'No matching Reddit posts found in the public search index.',
    )
    const ready =
      'watchlistReady' in result ? result.watchlistReady === true : failures.length === 0
    if (!ready)
      return reply.code(400).send({
        message:
          failures.join(' ') || 'The search could not finish. Retry before saving this watchlist.',
      })
    const leadIds = [...new Set(result.rows.map((lead) => lead.id))]
    const seen = new Set(current?.seenIds ?? current?.leadIds ?? [])
    const forum = result.mode === 'web' && sourceCollection(result.criteria.category)
    const discussions = forum
      ? result.sources
          .flatMap((source) => {
            let url: URL
            try {
              url = new URL(source.url)
            } catch {
              return []
            }
            if (forum === 'Bluesky') {
              if (
                url.origin !== 'https://bsky.app' ||
                !/^\/profile\/did:(?:plc:[a-z2-7]{24}|web:[a-z0-9.-]+)\/post\/[a-zA-Z0-9._~:-]+$/.test(
                  url.pathname,
                )
              )
                return []
              const id = 'bsky-post-' + url.pathname
              return [{ ...source, id, fresh: !seen.has(id) }]
            }
            if (forum === 'Company announcements') {
              const release = /^\/news-releases\/[^/]+-(\d+)\.html$/.exec(url.pathname)
              const id =
                url.origin === 'https://www.prnewswire.com' && release
                  ? 'prnewswire-' + release[1]
                  : url.protocol === 'https:' &&
                      url.hostname.replace(/^www\./, '') === result.criteria.market &&
                      url.pathname !== '/'
                    ? 'issuer-' +
                      createHash('sha256')
                        .update(
                          url.hostname.replace(/^www\./, '') + url.pathname.replace(/\/$/, ''),
                        )
                        .digest('hex')
                    : undefined
              if (!id) return []
              return [{ ...source, id, fresh: !seen.has(id) }]
            }
            if (forum === 'Hacker News') {
              const item = url.searchParams.get('id')
              if (
                url.origin !== 'https://news.ycombinator.com' ||
                url.pathname !== '/item' ||
                !item ||
                !/^\d+$/.test(item)
              )
                return []
              const id = 'hn-' + item
              return [
                {
                  ...source,
                  id,
                  url: 'https://news.ycombinator.com/item?id=' + item,
                  fresh: !seen.has(id),
                },
              ]
            }
            const post = /^\/r\/\w+\/comments\/([a-z0-9]+)(?:\/[^/]+)?\/?$/i.exec(url.pathname)
            if (
              !post ||
              url.protocol !== 'https:' ||
              !/^(?:www\.|old\.)?reddit\.com$/i.test(url.hostname)
            )
              return []
            const id = 'reddit-' + post[1].toLowerCase()
            return [{ ...source, id, fresh: !seen.has(id) }]
          })
          .filter((post, i, all) => all.findIndex((other) => other.id === post.id) === i)
      : undefined
    const matchIds = discussions?.map((post) => post.id) ?? leadIds
    const freshIds = matchIds.filter((id) => !seen.has(id))
    const newCount = freshIds.length
    for (const id of matchIds) seen.add(id)
    const next = {
      id: previous?.id ?? randomUUID(),
      mode: result.mode,
      prompt: query,
      date: new Date().toISOString(),
      leadIds,
      ...(discussions && { discussions }),
      ...(forum === 'Bluesky' && { sourceKind: 'posts' as const }),
      ...(forum === 'Company announcements' && { sourceKind: 'announcements' as const }),
      seenIds: [...seen],
      newCount,
    }
    if (!forum) {
      latest.watchResults ??= {}
      latest.watchResults[next.id] = { ...result, freshIds }
    }
    latest.watchlists = [next, ...latest.watchlists.filter((item) => item.id !== next.id)]
    latest.usageEvents = [
      {
        date: next.date,
        source: 'Watchlists' as const,
        label: next.prompt,
        results: matchIds.length,
      },
      ...(latest.usageEvents ?? []),
    ].slice(0, 200)
    saveWorkspace(id, latest)
    return next
  })
}
