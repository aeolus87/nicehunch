import { fetchApproved } from './fetch-approved.js'
import { limited } from './public-page.js'
import type { Lead } from '../leads/lead.model.js'

const roles = {
  CEO: 'P169',
  'chief executive officer': 'P169',
  founder: 'P112',
  founders: 'P112',
} as const
export function leadershipBrief(prompt: string) {
  const match = prompt
    .trim()
    .match(
      /^(?:(?:find|show)(?: me)? |who (?:is|are|was) )?(?:the )?(?:current )?(CEO|chief executive officer|founders?) (?:of|at|for) ([\p{L}\p{N}][\p{L}\p{N} &.'’-]{0,79})[?.!]?$/iu,
    )
  if (!match || /\b(?:with|and|including|whose|that|was)\b/i.test(prompt)) return
  const role = match[1].toLowerCase()
  return {
    company: match[2].replace(/[?.!]$/, '').trim(),
    role: role === 'ceo' ? ('CEO' as const) : (role as keyof typeof roles),
  }
}
type Claim = {
  rank?: string
  qualifiers?: Record<string, { datavalue?: { value?: { time?: string } } }[]>
  mainsnak?: { datavalue?: { value?: { id?: string } } }
}
type Entity = { labels?: { en?: { value: string } }; claims?: Record<string, Claim[]> }
type Reply = { search?: { id: string; label: string }[]; entities?: Record<string, Entity> }
async function wikidata(params: Record<string, string>, signal: AbortSignal): Promise<Reply> {
  const url = new URL('https://www.wikidata.org/w/api.php')
  url.search = new URLSearchParams({ ...params, format: 'json' }).toString()
  const res = await fetchApproved(url, 2_000_000, signal)
  if (!res.ok) throw Error('Leadership source unavailable')
  const data = JSON.parse(await limited(res, 2_000_000))
  if (data.error) throw Error('Leadership lookup failed')
  return data
}
export async function lookupLeadership(
  plan: NonNullable<ReturnType<typeof leadershipBrief>>,
  signal: AbortSignal,
  request = wikidata,
): Promise<Lead[]> {
  const listing = await request(
    { action: 'wbsearchentities', language: 'en', search: plan.company, limit: '8' },
    signal,
  )
  const exact = listing.search?.filter((r) => r.label.toLowerCase() === plan.company.toLowerCase())
  if (!exact || exact.length !== 1) return []
  const company = exact[0]
  const details = await request(
    { action: 'wbgetentities', ids: company.id, props: 'claims' },
    signal,
  )
  const property = roles[plan.role]
  const claims = (details.entities?.[company.id]?.claims?.[property] ?? []).filter((c) => {
    if (c.rank === 'deprecated' || c.qualifiers?.P582?.length) return false
    const start = c.qualifiers?.P580?.[0]?.datavalue?.value?.time
    return !start || start.slice(1, 11) <= new Date().toISOString().slice(0, 10)
  })
  const preferred = claims.filter((c) => c.rank === 'preferred')
  const ids = [
    ...new Set(
      (preferred.length ? preferred : claims)
        .map((c) => c.mainsnak?.datavalue?.value?.id)
        .filter((id): id is string => !!id && /^Q\d+$/.test(id)),
    ),
  ].slice(0, 20)
  if (!ids.length) return []
  const people = await request(
    { action: 'wbgetentities', ids: ids.join('|'), props: 'labels|claims', languages: 'en' },
    signal,
  )
  return ids.flatMap((id) => {
    const person = people.entities?.[id]
    const name = person?.labels?.en?.value
    if (!name || !person?.claims?.P31?.some((c) => c.mainsnak?.datavalue?.value?.id === 'Q5'))
      return []
    const title = property === 'P169' ? 'CEO' : 'Founder'
    return [
      {
        id: 'wikidata-' + company.id + '-' + property + '-' + id,
        name,
        kind: title + ' at ' + company.label,
        market: '',
        address: '',
        source: 'https://www.wikidata.org/wiki/' + company.id + '#' + property,
        directory: 'https://www.wikidata.org/wiki/' + id,
        signal: company.label + ' lists ' + name + ' as ' + title + ' in Wikidata.',
        checked: new Date().toISOString(),
      },
    ]
  })
}
