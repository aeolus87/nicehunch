import {
  socialAccount,
  meetsContact,
  requestedContact,
  normalizeContactWords,
} from '@briefavane/core'
import { fetchApproved } from './fetch-approved.js'
import { limited } from './public-page.js'
import type { Lead } from '../leads/lead.model.js'

const businesses = [
  { brief: /^(?:bookshops?|bookstores?)$/i, terms: ['bookshop', 'bookstore'], label: 'Bookshop' },
  {
    brief: /^design studios?$/i,
    terms: ['design studio', 'design agency', 'branding studio'],
    label: 'Design studio',
  },
  {
    brief: /^(?:publishing houses?|publishers?)$/i,
    terms: ['publishing house', 'independent publisher', 'publishing company'],
    label: 'Publisher',
  },
  {
    brief: /^(?:record stores?|record shops?)$/i,
    terms: ['record store', 'record shop'],
    label: 'Record shop',
  },
  { brief: /^brewer(?:y|ies)$/i, terms: ['brewery', 'brewing company'], label: 'Brewery' },
  { brief: /^bak(?:ery|eries)$/i, terms: ['bakery', 'bakeshop'], label: 'Bakery' },
]
const plain = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
export function blueskyBrief(prompt: string) {
  const contactTail =
    / with (?:an? )?(?:public |published )?(?:email|phone)(?: (?:and|or) (?:an? )?(?:public |published )?(?:email|phone))?[.!?]?$/i
  const normalized = prompt.trim().replace(/ with .+$/i, (tail) => normalizeContactWords(tail))
  const tail = contactTail.exec(normalized)
  const contact = tail ? requestedContact(tail[0]) : undefined
  const brief = tail ? normalized.slice(0, tail.index) : prompt.trim()
  const topic =
    /^(?:find|show|give)(?: me)?\s+(?:(\d{1,3})\s+)?bluesky (?:accounts?|profiles?) mentioning ["“]([^"”\n]{2,70})["”][.!?]?$/i.exec(
      brief,
    )
  if (topic)
    return {
      kind: { terms: [topic[2]], label: 'Public profile' },
      city: undefined,
      limit: Math.max(1, Math.min(50, Number(topic[1] || 20))),
      contact,
      topicOnly: true,
    }
  const match =
    /^(?:find|show|give)(?: me)?\s+(?:(\d{1,3})\s+)?(.+?)(?: in ([\p{L}][\p{L} .’-]{0,45}?))? on bluesky[.!?]?$/iu.exec(
      brief,
    )
  if (!match) return
  const kind = businesses.find((b) => b.brief.test(match[2]))
  if (!kind) return
  return {
    kind,
    topicOnly: false,
    city: match[3]?.trim(),
    limit: Math.max(1, Math.min(50, Number(match[1] || 20))),
    contact,
  }
}
type Plan = NonNullable<ReturnType<typeof blueskyBrief>>
type Actor = {
  did?: string
  handle?: string
  displayName?: string
  description?: string
  labels?: { val?: string }[]
}
async function readActors(
  url: URL,
  signal: AbortSignal,
): Promise<{ actors: Actor[]; cursor?: string }> {
  const r = await fetchApproved(url, 1_000_000, signal)
  if (!r.ok) throw Error('Public social search unavailable')
  const data = JSON.parse(await limited(r, 1_000_000))
  if (!Array.isArray(data.actors)) throw Error('Invalid account-search response')
  return data
}
function businessProfile(a: Actor, plan: Plan): Lead | undefined {
  if (
    !a?.did ||
    !/^did:(?:plc:[a-z2-7]{24}|web:[a-z\d.-]+)$/i.test(a.did) ||
    !a.handle ||
    !a.displayName ||
    !a.description ||
    a.labels?.some((l) => ['!hide', '!warn', '!no-unauthenticated'].includes(l.val ?? ''))
  )
    return
  const profile = socialAccount('https://bsky.app/profile/' + a.handle)
  if (!profile || profile.handle !== a.handle) return
  const name = plain(a.displayName),
    bio = plain(a.description)
  const words = (s: string, term: string) => (' ' + s + ' ').includes(' ' + term + ' ')
  // A bookseller's employer or a studio's customer can be mentioned in a personal bio.
  if (
    !plan.topicOnly &&
    (/^(?:i am|i m|writer|author|illustrator|journalist|designer|employee|owner of|founder of)\b/.test(
      bio,
    ) ||
      /\b(?:fan account|parody account|formerly a|permanently closed|now closed)\b/.test(bio))
  )
    return
  const business = plan.topicOnly
    ? words(bio, plain(plan.kind.terms[0])) || words(name, plain(plan.kind.terms[0]))
    : plan.kind.terms.some(
        (t) =>
          words(name, t) ||
          (words(bio, t) &&
            (bio.startsWith(t + ' ') ||
              bio === t ||
              new RegExp(
                '(?:^| )(?:an?|the|independent|local|our|queer|small|creative|graphic|neighbourhood|neighborhood) ' +
                  t +
                  '(?: |$)',
              ).test(bio))),
      )
  if (
    !business ||
    (!plan.topicOnly &&
      plan.kind.label === 'Bookshop' &&
      /\bbookshop (?:crawl|tour|directory|awards)\b/.test(name))
  )
    return
  if (plan.city) {
    const city = plain(plan.city)
    const statements = a.description.split(/[.!?;|\n]/u).map(plain)
    const local = statements.some((line) => {
      if (
        !words(line, city) ||
        /\b(?:ships?|shipping|deliver(?:y|ies)?|clients?|tours?|events? in|annual(?:ly)?)\b/.test(
          line,
        )
      )
        return false
      const before = line.slice(0, (' ' + line + ' ').indexOf(' ' + city + ' '))
      return (
        /(?:^| )(?:in|at|based in|located in|visit us at|find us at) .{0,65}$/.test(before + ' ') ||
        /(?:^| )(?:north|south|east|west|central|ne|nw|se|sw) $/.test(before + ' ') ||
        (line.startsWith(city + ' s ') && plan.kind.terms.some((term) => words(line, term)))
      )
    })
    if (!words(name, city) && !local) return
  }
  const emails = a.description.match(/[\w.+%-]+@[\w.-]+\.[a-z]{2,}/gi) ?? []
  const email = emails.find((e) =>
    /^(?:info|shop|hello|sales|contact|orders|enquir(?:y|ies)|inquir(?:y|ies)|studio|office|bookshop|press|submissions)@/i.test(
      e,
    ),
  )
  const number = a.description
    .match(
      /\b(?:business phone|phone|telephone|tel|call us)[.:\s]*([+(]?\d[\d ()+.-]{5,22}\d)/i,
    )?.[1]
    ?.trim()
  const digits = number?.replace(/\D/g, '').length ?? 0
  const phone = digits >= 7 && digits <= 15 ? number : undefined
  if (plan.contact && !meetsContact({ email, phone }, plan.contact)) return
  const checked = new Date().toISOString()
  return {
    id: 'bsky-' + a.did,
    name: a.displayName,
    market: plan.city ?? '',
    kind: plan.kind.label,
    address: '',
    email,
    phone,
    source: profile.url,
    socials: [{ platform: 'Bluesky', url: profile.url, source: profile.url, checked }],
    checked,
    signal: 'Public Bluesky profile: ' + a.description.slice(0, 420),
  }
}

export async function searchBluesky(plan: Plan, signal: AbortSignal, read = readActors) {
  const rows: Lead[] = [],
    warnings: string[] = []
  const seen = new Set<string>(),
    contacts = new Set<string>()
  let requests = 0,
    successes = 0
  for (const term of plan.kind.terms) {
    let cursor: string | undefined
    const cursors = new Set<string>()
    for (let page = 0; page < 2 && !signal.aborted && rows.length < plan.limit; page++) {
      const url = new URL('https://public.api.bsky.app/xrpc/app.bsky.actor.searchActors')
      url.searchParams.set('q', term)
      url.searchParams.set('limit', '100')
      if (cursor) url.searchParams.set('cursor', cursor)
      try {
        requests++
        const data = await read(url, signal)
        successes++
        for (const actor of data.actors) {
          if (!actor?.did || seen.has(actor.did)) continue
          seen.add(actor.did)
          const row = businessProfile(actor, plan)
          if (!row || (row.email && contacts.has(row.email.toLowerCase()))) continue
          if (row.email) contacts.add(row.email.toLowerCase())
          rows.push(row)
          if (rows.length >= plan.limit) break
        }
        cursor = data.cursor
        if (!cursor || cursors.has(cursor)) break
        cursors.add(cursor)
      } catch {
        break
      }
    }
    if (rows.length >= plan.limit || signal.aborted) break
  }
  if (successes < requests) warnings.push('Some public Bluesky searches were unavailable.')
  if (rows.length < plan.limit)
    warnings.push(
      'Fewer matching business profiles appeared in the public search results reviewed.',
    )
  return {
    mode: 'web' as const,
    criteria: {
      market: plan.city ?? '',
      category: plan.kind.label,
      contact: plan.contact ?? 'Bluesky',
    },
    screened: seen.size,
    requested: plan.limit,
    rows,
    sources: rows.map((r) => ({ url: r.source, title: r.name, description: r.signal })),
    warnings,
  }
}
