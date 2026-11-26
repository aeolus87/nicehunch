import { parseFragment, type DefaultTreeAdapterMap } from 'parse5'
import { meetsContact } from '@briefavane/core'
import { creatorContact } from './creator-screen.js'
import {
  creatorCriteria,
  discoverCreators,
  matchesCreatorBio,
  type CreatorPlan,
} from './creator-niche.js'
import { fetchApproved } from './fetch-approved.js'
import { limited } from './public-page.js'
import type { Lead } from '../leads/lead.model.js'

function profileText(html: string) {
  const text = (n: DefaultTreeAdapterMap['node']): string => {
    if ('value' in n) return n.value
    if (!('childNodes' in n)) return ''
    const block = 'tagName' in n && ['br', 'p', 'div'].includes(n.tagName)
    return (block ? '\n' : '') + n.childNodes.map(text).join('') + (block ? '\n' : '')
  }
  return text(parseFragment(html)).trim()
}
type Account = {
  id: string
  username: string
  acct: string
  display_name: string
  note: string
  url: string
  followers_count: number
  bot?: boolean
  locked?: boolean
  discoverable?: boolean
  moved?: unknown
  fields?: { name: string; value: string }[]
}
export function directoryCreator(
  account: Account,
  origin: string,
  plan: CreatorPlan,
): Lead | undefined {
  if (
    !account ||
    account.bot ||
    account.locked ||
    account.moved ||
    account.discoverable === false ||
    !/^\w+$/.test(account.username) ||
    account.acct !== account.username ||
    account.url !== origin + '/@' + account.username ||
    !Number.isSafeInteger(account.followers_count) ||
    account.followers_count < plan.min ||
    account.followers_count > plan.max ||
    typeof account.note !== 'string'
  )
    return
  const bio = profileText(account.note)
  if (!matchesCreatorBio({ description: bio, handle: account.username, did: account.url }, plan))
    return
  const fields = (Array.isArray(account.fields) ? account.fields : [])
    .filter((f) => f && typeof f.name === 'string' && typeof f.value === 'string')
    .map((f) => f.name.trim() + ': ' + profileText(f.value))
  const contact = creatorContact([bio, ...fields].join('\n'))
  if (plan.contact && !meetsContact(contact, plan.contact)) return
  return {
    id: 'mastodon-creator-' + new URL(origin).hostname + '-' + account.id,
    name: account.display_name?.trim() || account.username,
    source: account.url,
    market: plan.us ? 'United States (self-reported)' : '',
    address: '',
    kind: 'Creator partnership prospect',
    ...contact,
    ...(contact.phone && { phoneSource: account.url }),
    signal: account.followers_count + ' followers · ' + bio.slice(0, 220),
    checked: new Date().toISOString(),
  }
}
async function mastodonCreators(plan: CreatorPlan, signal: AbortSignal) {
  const origin = plan.niche === 'photographers' ? 'https://photog.social' : 'https://mastodon.art'
  const rows: Lead[] = [],
    seen = new Set<string>(),
    warnings: string[] = []
  const pages = await Promise.allSettled(
    [0, 80, 160, 240].map(async (offset) => {
      const url = new URL('/api/v1/directory', origin)
      url.search = new URLSearchParams({
        limit: '80',
        offset: String(offset),
        local: 'true',
        order: 'active',
      }).toString()
      const res = await fetchApproved(url, 600000, signal, undefined, true)
      if (!res.ok) throw Error()
      const data = JSON.parse(await limited(res, 600000))
      if (!Array.isArray(data)) throw Error()
      return data as Account[]
    }),
  )
  for (const page of pages) {
    if (page.status === 'rejected') {
      warnings.push('A Mastodon directory page was unavailable.')
      continue
    }
    for (const a of page.value) {
      if (!a?.id || seen.has(a.id)) continue
      seen.add(a.id)
      const row = directoryCreator(a, origin, plan)
      if (row && rows.length < plan.limit) rows.push(row)
    }
  }
  return { rows, screened: seen.size, warnings }
}
export async function crossPlatformCreators(plan: CreatorPlan, signal: AbortSignal) {
  if (plan.mastodonOnly) {
    const unsupported = plan.engagement !== undefined || plan.niche === 'fitness creators'
    const result = unsupported
      ? {
          rows: [],
          screened: 0,
          warnings: [
            'Mastodon discovery does not support this combination of niche and engagement filters.',
          ],
        }
      : await mastodonCreators(plan, AbortSignal.any([signal, AbortSignal.timeout(12000)]))
    const warnings = [...new Set(result.warnings)]
    if (!unsupported && result.rows.length < plan.limit)
      warnings.push(
        'Found ' +
          result.rows.length +
          ' of ' +
          plan.limit +
          ' requested creators in the Mastodon directory.',
      )
    return {
      ...result,
      watchlistReady: result.warnings.length === 0 && !signal.aborted,
      mode: 'web' as const,
      requested: plan.limit,
      criteria: creatorCriteria(plan, 'Mastodon'),
      warnings,
      sources: result.rows.map((r) => ({ url: r.source, title: r.name, description: r.signal })),
    }
  }
  if (plan.engagement !== undefined || plan.niche === 'fitness creators')
    return discoverCreators(plan, signal)
  const [bluesky, directory] = await Promise.all([
    discoverCreators(plan, signal),
    mastodonCreators(plan, AbortSignal.any([signal, AbortSignal.timeout(12000)])),
  ])
  const rows: Lead[] = [],
    seen = new Set<string>()
  for (let i = 0; i < Math.max(directory.rows.length, bluesky.rows.length); i++) {
    for (const row of [directory.rows[i], bluesky.rows[i]]) {
      if (!row || rows.length >= plan.limit) continue
      const keys = [row.id, row.email?.toLowerCase(), row.phone?.replace(/\D/g, '')].filter(
        (k): k is string => !!k,
      )
      if (keys.some((k) => seen.has(k))) continue
      keys.forEach((k) => seen.add(k))
      rows.push(row)
    }
  }
  const warnings = [
    ...new Set([
      ...bluesky.warnings.filter((w) => !w.includes('distinct profiles reviewed.')),
      ...directory.warnings,
    ]),
  ]
  if (rows.length < plan.limit)
    warnings.push(
      'Found ' +
        rows.length +
        ' of ' +
        plan.limit +
        ' requested creators in the public profiles reviewed.',
    )
  return {
    ...bluesky,
    watchlistReady: bluesky.watchlistReady && directory.warnings.length === 0 && !signal.aborted,
    criteria: { ...bluesky.criteria, market: plan.us ? 'United States' : 'Bluesky and Mastodon' },
    warnings,
    rows,
    screened: bluesky.screened + directory.screened,
    sources: rows.map((row) => ({ url: row.source, title: row.name, description: row.signal })),
  }
}
