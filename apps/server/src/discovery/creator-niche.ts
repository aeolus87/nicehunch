import {
  meetsContact,
  normalizeContactWords,
  requestedContact,
  socialAccount,
} from '@briefavane/core'
import { publisherReader } from './contact.js'
import { publicUrl } from './public-page.js'
import { readBluesky } from './company-posts.js'
import { creatorContact, screenCreators } from './creator-screen.js'

const niches = {
  'fitness creators': {
    queries: ['fitness', 'personal trainer', 'fitness coach', 'online coach', 'strength coach'],
    profession:
      /\b(?:fitness(?: (?:&|and) nutrition)? (?:creators?|coaches|coach|instructors?|trainers?)|personal trainers?|strength coaches|strength coach)\b/i,
  },
  illustrators: {
    queries: ['illustrator', 'illustration', 'editorial illustrator', 'fantasy illustrator'],
    profession: /\billustrator\b/i,
  },
  photographers: {
    queries: ['photographer', 'photography', 'sports photographer', 'wedding photographer'],
    profession: /\bphotographer\b/i,
  },
}
export function creatorNicheBrief(prompt: string) {
  const normalized = normalizeContactWords(prompt.trim().replace(/[.!?]$/, ''))
  const tail = / (?:with|and) ((?:email|phone)(?: (?:and|or) (?:email|phone))?)$/.exec(normalized)
  const subject = (tail ? normalized.slice(0, tail.index) : normalized).replace(
    /\b(bluesky|mastodon) (fitness creators|illustrators|photographers)\b/,
    '$2 on $1',
  )
  const usLocation = / (?:based in|in) (?:the )?(?:united states|usa|us)\b/
  const query = subject.replace(usLocation, '')
  const match =
    /^(?:find|show)(?: me)?(?: (\d{1,2}))? (us )?(fitness creators|illustrators|photographers)(?: on (?:bluesky|mastodon))?(?: with (\d+(?:\.\d+)?)(k|m)? to (\d+(?:\.\d+)?)(k|m)? followers)?(?: (?:with|and) engagement above (\d+(?:\.\d+)?)%)?$/.exec(
      query,
    )
  if (!match) return
  const amount = (n: string, u: string) => Number(n) * (u === 'm' ? 1e6 : u === 'k' ? 1000 : 1)
  const min = match[4] ? amount(match[4], match[5]) : 0
  const max = match[6] ? amount(match[6], match[7]) : Number.MAX_SAFE_INTEGER
  const limit = Number(match[1] ?? 10)
  if (
    !Number.isSafeInteger(min) ||
    !Number.isSafeInteger(max) ||
    max < min ||
    limit < 1 ||
    limit > 50
  )
    return
  return {
    ...(!query.includes(' on ') && { anyPlatform: true }),
    mastodonOnly: query.includes(' on mastodon'),
    ...(tail && { contact: requestedContact(tail[1]) }),
    limit,
    us: !!match[2] || usLocation.test(subject),
    niche: match[3] as keyof typeof niches,
    min,
    max,
    engagement: match[8] === undefined ? undefined : Number(match[8]),
  }
}
export type CreatorPlan = NonNullable<ReturnType<typeof creatorNicheBrief>>
type Profile = {
  did: string
  handle: string
  displayName?: string
  description?: string
  followersCount?: number
  labels?: { val: string }[]
}
const usState =
  /^(?:Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|District of Columbia|Florida|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming)$/

function hasUSLocationLine(bio: string) {
  return bio.split(/[\n|]/).some((line) => {
    const location =
      /^(?:[\p{Extended_Pictographic}\uFE0F\s]+)?(?:[Bb]ased in |[Ll]iving in |[Ll]ocated in )?([A-Z][\w.'-]*(?: [A-Z][\w.'-]*){0,4}),\s*([A-Z][a-z]+(?: [A-Z][a-z]+){0,2})(?:[.!] |[.!]?$)/u.exec(
        line.trim(),
      )
    return (
      !!location &&
      !/^(?:Serving|Visiting|From|Previously|Formerly|Near|Outside|Traveling|Touring|Moving)\b/i.test(
        location[1],
      ) &&
      usState.test(location[2])
    )
  })
}

export function matchesCreatorBio(profile: Profile, plan: CreatorPlan) {
  const bio = profile.description || ''
  if (
    !niches[plan.niche].profession.test(bio) ||
    /\b(?:fan account|parody|directory of|looking for (?:an? )?(?:illustrator|photographer|trainer)|former (?:illustrator|photographer|trainer))\b/i.test(
      bio,
    )
  )
    return false
  return (
    !plan.us ||
    hasUSLocationLine(bio) ||
    /(?:📍|\b(?:based|located|living) in )\s*[A-Z][A-Za-z .'-]{1,35},\s*(?:AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)\b/.test(
      bio,
    ) ||
    /\b(?:based in|living in|located in) (?:the )?(?:USA|U\.S\.A\.|United States|US)\b|\b(?:US|USA|United States)[- ]based\b/i.test(
      bio,
    )
  )
}
async function starterPackMembers(query: string, signal: AbortSignal, read: typeof readBluesky) {
  const search = new URL('https://public.api.bsky.app/xrpc/app.bsky.graph.searchStarterPacks')
  search.search = new URLSearchParams({ q: query, limit: '50' }).toString()
  const { starterPacks } = await read(search, signal)
  if (!Array.isArray(starterPacks)) throw Error('Invalid starter-pack search response')
  type Pack = {
    record?: { list?: string }
    joinedAllTimeCount?: number
    labels?: { val: string }[]
  }
  const packs = (starterPacks as Pack[])
    .filter(
      (p) => !p?.labels?.some((l) => ['!hide', '!warn', '!no-unauthenticated'].includes(l.val)),
    )
    .sort((a, b) => (b?.joinedAllTimeCount || 0) - (a?.joinedAllTimeCount || 0))
  const lists = new Set<string>()
  for (const p of packs) {
    const uri = p?.record?.list
    if (
      typeof uri === 'string' &&
      /^at:\/\/did:[^/?#]+\/app\.bsky\.graph\.list\/[a-zA-Z0-9._~:-]+$/.test(uri)
    )
      lists.add(uri)
    if (lists.size === 4) break
  }
  const batches = await Promise.allSettled(
    [...lists].map(async (list) => {
      const url = new URL('https://public.api.bsky.app/xrpc/app.bsky.graph.getList')
      url.search = new URLSearchParams({ list, limit: '100' }).toString()
      const data = await read(url, signal)
      if (data.list?.uri !== list || !Array.isArray(data.items))
        throw Error('Invalid list response')
      return data.items
        .map((item: { subject?: Profile }) => item.subject)
        .filter(Boolean) as Profile[]
    }),
  )
  return {
    actors: batches.flatMap((b) => (b.status === 'fulfilled' ? b.value : [])),
    partial: batches.some((b) => b.status === 'rejected'),
  }
}
function creatorPortfolio(profile: Profile) {
  const key = profile.displayName?.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (!key || key.length < 5) return
  // Limit creator attribution to a portfolio linked by its owner under their display name.
  for (const match of (profile.description || '').matchAll(
    /(?:^|\n)\s*(?:portfolio:\s*|website:\s*)?(https:\/\/[^\s<>]+)\s*(?=\n|$)/gi,
  )) {
    try {
      const url = publicUrl(match[1])
      if (url.hostname.replace(/^www\./, '').split('.')[0] === key) return url
    } catch {
      continue
    }
  }
}
export async function portfolioEmail(
  profile: Profile,
  signal: AbortSignal,
  reader = publisherReader,
) {
  const url = creatorPortfolio(profile)
  if (url) {
    const read = reader(url, signal)
    const home = await read(url)
    const pages = [home]
    const path = home.links
      .map((l) => {
        try {
          return publicUrl(l, url)
        } catch {
          return undefined
        }
      })
      .find((l) => l?.origin === url.origin && /^\/(?:contact|about)(?:-me)?\/?$/i.test(l.pathname))
    if (path) {
      const about = await read(path).catch(() => undefined)
      if (about) pages.push(about)
    }
    for (const page of pages) {
      const hits = [
        ...page.text.matchAll(
          /\b(?:reach (?:me |out )?at|(?:business (?:inquiries|enquiries)|contact me|email me)(?: at|\s*:))\s*([\w.%+-]+@[\w.-]+\.[a-z]{2,})\b/gi,
        ),
      ]
      const emails = new Set(
        hits
          .filter(
            (m) =>
              !/(?:do not|don’t|don't|never)\s*$/i.test(
                page.text.slice(Math.max(0, m.index - 16), m.index),
              ),
          )
          .map((m) => m[1].toLowerCase()),
      )
      if (emails.size === 1) return { email: [...emails][0], source: page.url.href }
    }
  }
}
export async function discoverCreators(plan: CreatorPlan, signal: AbortSignal, read = readBluesky) {
  const warnings: string[] = [],
    rows: Awaited<ReturnType<typeof screenCreators>>['rows'] = []
  const identities = new Map<string, string>()
  const api = (method: string) =>
    new URL('https://public.api.bsky.app/xrpc/app.bsky.actor.' + method)
  const seen = new Set<string>()
  let inRange = 0
  try {
    const searches = await Promise.allSettled([
      ...niches[plan.niche].queries.map(async (q) => {
        const search = api('searchActors')
        search.searchParams.set('q', q)
        search.searchParams.set('limit', '100')
        const data = await read(search, signal)
        if (!Array.isArray(data.actors)) throw Error()
        return { actors: data.actors as Profile[], partial: false }
      }),
      starterPackMembers(plan.niche === 'fitness creators' ? 'fitness' : plan.niche, signal, read),
    ])
    for (const result of searches) {
      if (result.status === 'rejected') {
        warnings.push('A public account index query was unavailable.')
        continue
      }
      if (result.value.partial) warnings.push('Some public starter-pack lists were unavailable.')
      for (const a of result.value.actors) {
        if (!a || typeof a.did !== 'string' || seen.has(a.did)) continue
        seen.add(a.did)
        if (
          !a ||
          typeof a.handle !== 'string' ||
          typeof a.did !== 'string' ||
          socialAccount('https://bsky.app/profile/' + a.handle)?.handle !== a.handle ||
          !matchesCreatorBio(a, plan)
        )
          continue
        identities.set(a.did, a.handle)
      }
    }
    const eligible: Profile[] = []
    const ids = [...identities.keys()]
    for (let start = 0; start < ids.length && !signal.aborted; start += 100) {
      const requests = []
      for (let i = start; i < Math.min(start + 100, ids.length); i += 25) {
        const url = api('getProfiles')
        for (const id of ids.slice(i, i + 25)) url.searchParams.append('actors', id)
        requests.push(read(url, signal))
      }
      const hydrated = await Promise.allSettled(requests)
      for (const batch of hydrated) {
        if (batch.status === 'rejected' || !Array.isArray(batch.value?.profiles)) {
          warnings.push('A batch of public profiles was unavailable.')
          continue
        }
        for (const p of batch.value.profiles as Profile[]) {
          if (
            p &&
            identities.get(p.did) === p.handle &&
            Number.isSafeInteger(p.followersCount) &&
            p.followersCount! >= plan.min &&
            p.followersCount! <= plan.max &&
            matchesCreatorBio(p, plan)
          )
            eligible.push(p)
        }
      }
    }
    inRange = eligible.length
    const candidates = eligible.filter((p) => {
      if (!plan.contact) return true
      const contact = creatorContact(p.description || '')
      if (meetsContact(contact, plan.contact)) return true
      return (
        plan.contact !== 'phone' &&
        (plan.contact !== 'both' || !!contact.phone) &&
        !!creatorPortfolio(p)
      )
    })
    for (let i = 0; i < candidates.length && rows.length < plan.limit && !signal.aborted; i += 6) {
      const batch = candidates.slice(i, i + 6)
      const profiles = new Map(batch.map((p) => [p.handle, p]))
      const reuse = async (url: URL, s: AbortSignal) =>
        url.pathname.endsWith('.getProfile')
          ? profiles.get(url.searchParams.get('actor')!)
          : read(url, s)
      const result = await screenCreators(
        batch.map((p) => p.handle),
        signal,
        reuse,
        plan,
      )
      warnings.push(...result.warnings)
      const qualified = await Promise.all(
        result.rows.map(async (row) => {
          if (
            plan.contact &&
            !meetsContact(row, plan.contact) &&
            !row.email &&
            plan.contact !== 'phone'
          ) {
            const portfolio = await portfolioEmail(
              profiles.get(row.name.slice(1))!,
              AbortSignal.any([signal, AbortSignal.timeout(5000)]),
            ).catch(() => undefined)
            if (portfolio) Object.assign(row, portfolio)
          }
          return row
        }),
      )
      for (const row of qualified) {
        if (plan.contact && !meetsContact(row, plan.contact)) continue
        const profile = profiles.get(row.name.slice(1))!
        row.name = profile.displayName?.trim() || row.name
        row.market = plan.us ? 'United States (self-reported)' : ''
        row.signal += ' · ' + profile.description!.slice(0, 220)
        rows.push(row)
        if (rows.length === plan.limit) break
      }
    }
  } catch {
    warnings.push('Public creator search could not be completed.')
  }
  const watchlistReady = warnings.length === 0 && !signal.aborted
  if (rows.length < plan.limit)
    warnings.push(
      seen.size +
        ' distinct profiles reviewed. ' +
        identities.size +
        ' matched the biography requirements. ' +
        (plan.min || plan.max < Number.MAX_SAFE_INTEGER
          ? inRange + ' also matched the follower range. '
          : '') +
        'Found ' +
        rows.length +
        ' of ' +
        plan.limit +
        ' requested profiles.',
    )
  return {
    mode: 'web' as const,
    criteria: creatorCriteria(plan, 'Bluesky'),
    watchlistReady,
    requested: plan.limit,
    rows,
    screened: seen.size,
    warnings,
    sources: rows.map((r) => ({ url: r.source, title: r.name, description: r.signal })),
  }
}

export function creatorCriteria(plan: CreatorPlan, platform: string) {
  return {
    market: plan.us ? 'United States' : platform,
    category: plan.niche,
    contact: plan.contact
      ? { email: 'Email', phone: 'Phone', both: 'Email and phone', either: 'Email or phone' }[
          plan.contact
        ]
      : 'Public profile',
  }
}
