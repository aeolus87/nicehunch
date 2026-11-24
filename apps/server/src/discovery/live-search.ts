import type { Lead } from '../leads/lead.model.js'
import { discover } from './directory.js'
import { checkClinic } from './contact.js'

export function isPilot(prompt: string) {
  return /\bsydney\b/i.test(prompt) && /dent(al|ist)/i.test(prompt) && /\bemails?\b/i.test(prompt)
}
export function supportedPilot(prompt: string) {
  return (
    isPilot(prompt) &&
    !prompt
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
export async function scan(directory = discover, check = checkClinic) {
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
  const rows: Lead[] = [],
    emails = new Set<string>()
  let next = 0,
    attempted = 0,
    unavailable = 0
  async function worker() {
    while (next < Math.min(queue.length, 20) && !signal.aborted) {
      const c = queue[next++]
      attempted++
      try {
        const proof = await check(
          c.name,
          c.site!,
          AbortSignal.any([signal, AbortSignal.timeout(26000)]),
        )
        if (proof && !emails.has(proof.email)) {
          emails.add(proof.email)
          rows.push({
            id: c.id,
            name: c.name,
            market: 'Sydney, AU',
            kind: 'Dental clinic',
            address: c.address,
            email: proof.email,
            source: proof.source,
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
    listedWebsites: queue.length,
    rows: rows.sort((a, b) => a.name.localeCompare(b.name)),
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
  const count = Math.max(1, Math.min(100, Number(prompt.match(/\b(\d+)\b/)?.[1] ?? 50)))
  return {
    ...data,
    mode: 'live' as const,
    cached,
    rows: data.rows.slice(0, count),
    criteria: { market: 'Sydney', category: 'Dental clinic', contact: 'Email' },
    warnings: [] as string[],
  }
}
