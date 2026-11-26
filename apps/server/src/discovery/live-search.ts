import type { Lead } from '../leads/lead.model.js'
import { directoryWebsite } from './clinic-listing.js'
import { discover } from './directory.js'
import { checkClinic } from './contact.js'

export function isPilot(prompt: string) {
  return /\bsydney\b/i.test(prompt) && /dent(al|ist)/i.test(prompt) && /\bemails?\b/i.test(prompt)
}
const implantRequirement =
  /\b(?:(?:that|which) (?:offer|provide)|offering|providing|with) (?:dental )?implants\b/i

export function supportedPilot(prompt: string) {
  return (
    isPilot(prompt) &&
    !prompt
      .replace(implantRequirement, ' ')
      .toLowerCase()
      .replace(/\d+|[^a-z\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .some(
        (w) =>
          ![
            'find',
            'search',
            'for',
            'show',
            'me',
            'please',
            'up',
            'to',
            'a',
            'an',
            'the',
            'in',
            'around',
            'near',
            'sydney',
            'au',
            'australia',
            'dental',
            'clinics',
            'clinic',
            'practices',
            'practice',
            'dentists',
            'dentist',
            'with',
            'public',
            'published',
            'business',
            'contact',
            'both',
            'phone',
            'numbers',
            'number',
            'email',
            'emails',
            'addresses',
            'address',
            'only',
            'and',
            'greater',
          ].includes(w),
      )
  )
}
export async function scan(directory = discover, check = checkClinic, recover = directoryWebsite) {
  const signal = AbortSignal.timeout(105000)
  const { scope, candidates } = await directory(signal)
  const sites = new Set<string>(),
    queue: typeof candidates = []
  for (const c of candidates) {
    if (!c.site) continue
    try {
      const key =
        new URL(c.site).hostname.toLowerCase().replace(/^www\./, '') + '|' + c.name.toLowerCase()
      if (sites.has(key)) continue
      sites.add(key)
      queue.push(c)
    } catch {
      continue
    }
  }
  const listed = queue.length
  const missing = candidates.filter((c) => !c.site)
  queue.push(...missing.filter((c) => c.suburb))
  let recovered = 0
  const emails = new Map<string, Lead>()
  let next = 0,
    attempted = 0,
    unavailable = 0
  async function worker() {
    while (next < Math.min(queue.length, 20) && !signal.aborted) {
      const c = queue[next++]
      try {
        let site = c.site
        if (!site && c.suburb) {
          const listing = await recover(
            c.name,
            c.suburb,
            AbortSignal.any([signal, AbortSignal.timeout(7500)]),
          ).catch(() => undefined)
          site = listing?.site
          if (site) recovered++
        }
        if (!site) continue
        attempted++
        const proof = await check(
          c.name,
          site,
          AbortSignal.any([signal, AbortSignal.timeout(26000)]),
        )
        if (proof) {
          const prior = emails.get(proof.email)
          if (prior && (prior.implantSource || !proof.implantSource)) continue
          emails.set(proof.email, {
            id: c.id,
            name: c.name,
            market: 'Sydney, AU',
            kind: 'Dental clinic',
            address: c.address,
            email: proof.email,
            phone: proof.phone,
            source: proof.source,
            socials: proof.socials,
            implantSource: proof.implantSource,
            checked: new Date().toISOString(),
            directory: c.directory,
            signal:
              'Business email published on the linked clinic website. Location and category from OpenStreetMap.',
          })
        }
      } catch {
        unavailable++
      }
    }
  }
  await Promise.all([worker(), worker(), worker()])
  return {
    scope,
    screened: candidates.length,
    attempted,
    unavailable,
    listedWebsites: listed + recovered,
    missingWebsites: missing.length - recovered,
    recoveredWebsites: recovered + queue.filter((candidate) => candidate.recoveredSite).length,
    rows: [...emails.values()].sort((a, b) => a.name.localeCompare(b.name)),
    checkedAt: new Date().toISOString(),
  }
}
let cache: { until: number; data: Awaited<ReturnType<typeof scan>> } | undefined
let pending: ReturnType<typeof scan> | undefined
export async function liveSearch(prompt: string) {
  const cached = !!cache && cache.until > Date.now()
  if (!cached && !pending)
    pending = scan()
      .then((data) => {
        cache = { until: Date.now() + 900000, data }
        return data
      })
      .finally(() => {
        pending = undefined
      })
  const data = cached ? cache!.data : await pending!
  return qualifyResults(data, prompt, cached)
}

export function qualifyResults(
  data: Awaited<ReturnType<typeof scan>>,
  prompt: string,
  cached: boolean,
) {
  const requiresImplants = implantRequirement.test(prompt)
  const requiresPhone = /\bphone\b/i.test(prompt)
  const matches = data.rows.filter(
    (lead) => (!requiresImplants || lead.implantSource) && (!requiresPhone || lead.phone),
  )
  const count = Math.max(1, Math.min(100, Number(prompt.match(/\b(\d+)\b/)?.[1] ?? 50)))
  return {
    ...data,
    mode: 'live' as const,
    cached,
    rows: matches.slice(0, count),
    requested: /\b\d+\b/.test(prompt) ? count : undefined,
    service: requiresImplants ? 'Dental implants' : undefined,
    criteria: {
      market: 'Sydney',
      category: 'Dental clinic',
      contact: requiresPhone ? 'Email and phone' : 'Email',
    },
    warnings: [] as string[],
  }
}
