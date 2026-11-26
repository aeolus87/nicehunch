import { latestFundingRound } from './company-funding.js'
import { checkVacancy } from './startup-vacancy.js'
import { businessContact, type ChannelRule } from './business-contact.js'
import { fetchApproved } from './fetch-approved.js'
import { publicUrl, limited } from './public-page.js'
import type { Lead } from '../leads/lead.model.js'

type Plan = {
  limit: number
  seed?: string
  sector?: string
  location?: string
  size?: { min: number; max: number }
  jobLocation?: string
  funding?: string
  hiring: boolean
  contact?: ChannelRule
}
export function startupBrief(prompt: string): Plan | undefined {
  const brief = prompt.trim().replace(/[.!?]$/, '')
  const suffix =
    /\s+with (?:a |an )?(?:public |published |business )?(email|phone)(?: (and|or) (?:a |an )?(?:public |published |business )?(email|phone))?$/i.exec(
      brief,
    )
  const withoutContact = suffix ? brief.slice(0, suffix.index) : brief
  const stage =
    / whose latest funding round (?:is|was) (Series [A-Z]|Seed VC|Pre-Seed|Seed)$/i.exec(
      withoutContact,
    )
  const scope = stage ? withoutContact.slice(0, stage.index) : withoutContact
  const funding = stage?.[1]
  // Remove only a complete headcount clause, leaving the remaining constraints for the parser.
  const range =
    /\s+with (\d{1,6})\s*(?:to|[-–])\s*(\d{1,6}) (?:employees|staff|people)(?=$| that are hiring| with open jobs)/i.exec(
      scope,
    )
  const size = range && { min: Number(range[1]), max: Number(range[2]) }
  if (size && (size.min < 1 || size.min > size.max)) return
  const text = range ? scope.replace(range[0], '') : scope
  const contact = suffix
    ? suffix[3] && suffix[3].toLowerCase() !== suffix[1].toLowerCase()
      ? suffix[2].toLowerCase() === 'and'
        ? 'both'
        : 'either'
      : (suffix[1].toLowerCase() as ChannelRule)
    : undefined
  const similar = text.match(
    /^(?:find|show)(?: me)? (?:(\d{1,3}) )?(?:YC |Y Combinator )?(?:compan(?:y|ies)|startups?) (?:like|similar to) (?:https?:\/\/)?([a-z0-9.-]+\.[a-z]{2,})\/?(?: (that are hiring))?$/i,
  )
  if (similar)
    return {
      limit: Math.min(100, Math.max(1, Number(similar[1] || 10))),
      contact,
      ...(size && { size }),
      ...(funding && { funding }),
      seed: similar[2].toLowerCase().replace(/^www\./, ''),
      hiring: !!similar[3],
    }
  if (!size && !funding && !/\b(?:YC|Y Combinator)\b/i.test(text)) return
  const filter = text.match(
    /^(?:find|show)(?: me)? (?:(\d{1,3}) )?(?:(?:YC|Y Combinator) )?(?:([\w &-]{2,60}?) )?(?:compan(?:y|ies)|startups?)(?: in ([\p{L} .’-]{2,60}?))?(?: (that are hiring|with open jobs)(?: in ([\p{L} .’-]{2,60}))?)?$/iu,
  )
  if (!filter || /\b(?:with|without|that|whose|and)\b/i.test(filter[3] || '')) return
  return {
    limit: Math.min(100, Math.max(1, Number(filter[1] || 10))),
    contact,
    ...(size && { size }),
    ...(funding && { funding }),
    sector: filter[2]?.trim(),
    location: filter[3]?.trim(),
    hiring: !!filter[4],
    jobLocation: filter[5]?.trim(),
  }
}
type Company = {
  id: number
  name: string
  host: string
  website?: string
  source: string
  industry: string
  subindustry: string
  tags: string[]
  location: string
  regions: string[]
  active: boolean
  hiring: boolean
  description: string
  product: string
  teamSize?: number
}
const key = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim()
const words = (s: string) =>
  new Set(
    key(s)
      .match(/[\p{L}\p{N}]{3,}/gu)
      ?.filter(
        (w) =>
          ![
            'the',
            'for',
            'and',
            'with',
            'from',
            'your',
            'that',
            'our',
            'platform',
            'company',
            'companies',
          ].includes(w),
      ) ?? [],
  )
// Use directory product categories mentioned by the seed itself. Broad sectors and
// deployment models alone do not identify what a company sells.
function seedCapability(seed: Company) {
  // A functional description is stronger than a shared sector. Prefer concrete
  // capabilities when the seed describes one. Keep the general taxonomy fallback.
  const capabilities = [
    {
      name: 'merchant payment acceptance',
      seed: /\b(?:accept(?:ing)? (?:online |card )?payments|payment gateway)\b/i,
      offering:
        /\b(?:accept(?:ing)? (?:online |card |international )?payments|(?:make|receive) and (?:accept|receive) payments|payment (?:gateway|processing|orchestration)|merchant acquir(?:ing|er))\b/i,
    },
    {
      name: 'software build and delivery',
      seed: /\b(?:devops|continuous integration|ci\/cd)\b/i,
      offering:
        /\b(?:devops|continuous (?:integration|delivery)|(?:build|run|develop|host|manage)[^.]{0,45}ci\/cd pipelines?|ci\/cd (?:platform|service))\b/i,
    },
  ]
  return capabilities.find((item) =>
    item.seed.test(seed.description + ' ' + seed.product.slice(0, 350)),
  )
}
function productTerms(
  seed: Company,
  companies: Company[],
  capability: ReturnType<typeof seedCapability>,
) {
  if (capability)
    return (c: Company) =>
      capability.offering.test(c.description + ' ' + c.product.slice(0, 350))
        ? [capability.name]
        : []
  const broad = new Set([
    'infrastructure',
    'software',
    'saas',
    'b2b',
    'b2c',
    'consumer',
    'enterprise',
    'technology',
    'ai',
    'artificial intelligence',
    'open source',
    'marketplace',
    'platform',
    'api',
    ...companies.map((c) => key(c.industry)),
  ])
  const vocabulary = new Set(
    companies.flatMap((c) => [...c.tags, c.subindustry.split(' -> ').at(-1) || '']).map(key),
  )
  const mentions = (body: string, term: string) =>
    (' ' + key(body).replace(/[^\p{L}\p{N}]+/gu, ' ') + ' ').includes(' ' + term + ' ')
  const terms = [...vocabulary].filter((t) => t.length > 2 && !broad.has(t))
  const headline = terms.filter((t) => mentions(seed.description, t))
  const selected = headline.length
    ? headline
    : terms.filter((t) => mentions(seed.product.slice(0, 400), t))
  if (selected.length)
    return (c: Company) =>
      selected.filter(
        (t) =>
          mentions(c.description, t) ||
          (c.tags.some((tag) => key(tag) === t) && mentions(c.product.slice(0, 240), t)),
      )
  const seedHeadline = words(seed.description)
  return (c: Company) =>
    [...words(c.description)].filter((t) => seedHeadline.has(t) && !broad.has(t))
}
function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}
let cache: { expires: number; data: Promise<Company[]> } | undefined
async function directory() {
  if (cache && cache.expires > Date.now()) return cache.data
  const data = (async () => {
    const max = 16_000_000
    const resp = await fetchApproved(
      new URL('https://yc-oss.github.io/api/companies/all.json'),
      max,
      AbortSignal.timeout(12000),
    )
    if (!resp.ok) throw Error('Startup directory unavailable')
    const raw: unknown = JSON.parse(await limited(resp, max))
    if (!Array.isArray(raw)) throw Error('Invalid directory')
    const rows: Company[] = []
    for (const c of raw) {
      if (
        !c ||
        !Number.isInteger(c.id) ||
        typeof c.name !== 'string' ||
        typeof c.slug !== 'string' ||
        !/^[a-z0-9-]+$/.test(c.slug) ||
        typeof c.industry !== 'string'
      )
        continue
      try {
        const website = publicUrl(c.website)
        const host = website.hostname.replace(/^www\./, '')
        rows.push({
          id: c.id,
          name: c.name,
          host,
          website: website.href,
          source: 'https://www.ycombinator.com/companies/' + c.slug,
          industry: c.industry,
          subindustry: typeof c.subindustry === 'string' ? c.subindustry : '',
          tags: [...new Set(strings(c.tags).filter((tag) => tag.trim()))],
          location: typeof c.all_locations === 'string' ? c.all_locations : '',
          regions: strings(c.regions),
          active: c.status === 'Active',
          hiring: c.isHiring === true,
          teamSize: Number.isSafeInteger(c.team_size) && c.team_size > 0 ? c.team_size : undefined,
          product: typeof c.long_description === 'string' ? c.long_description.slice(0, 600) : '',
          description: typeof c.one_liner === 'string' ? c.one_liner.slice(0, 350) : '',
        })
      } catch {
        /* Skip unpublished or malformed company domains. */
      }
    }
    return rows
  })()
  cache = { expires: Date.now() + 3600000, data }
  try {
    return await data
  } catch (e) {
    if (cache?.data === data) cache = undefined
    throw e
  }
}
export async function startupByHost(host: string) {
  const matches = (await directory()).filter((c) => c.active && c.host === host)
  return matches.length === 1 ? matches[0] : undefined
}
export async function searchStartups(
  plan: Plan,
  load = directory,
  lookup = businessContact,
  vacancy = checkVacancy,
  fundingLookup = latestFundingRound,
) {
  const rows: Lead[] = [],
    warnings: string[] = []
  let screened = 0
  try {
    const companies = await load()
    const seeds = plan.seed ? companies.filter((c) => c.host === plan.seed) : []
    const seed = seeds[0]
    if (plan.seed && seeds.length !== 1)
      warnings.push('The seed domain did not identify one company in the YC directory.')
    else {
      const tags = new Set(seed?.tags.map(key))
      const frequencies = new Map<string, number>()
      if (seed)
        for (const c of companies)
          for (const t of new Set(c.tags.map(key)))
            frequencies.set(t, (frequencies.get(t) || 0) + 1)
      const seedWords = words(seed ? seed.description + ' ' + seed.product : '')
      const termCounts = new Map<string, number>()
      let peers = 0
      if (seed) {
        for (const peer of companies) {
          if (!peer.active || peer.industry !== seed.industry) continue
          peers++
          for (const term of words(peer.description + ' ' + peer.product)) {
            if (seedWords.has(term)) termCounts.set(term, (termCounts.get(term) || 0) + 1)
          }
        }
      }
      const capability = seed && seedCapability(seed)
      const productMatch = seed && productTerms(seed, companies, capability)
      const sectors = plan.sector?.split(/\s+or\s+/i).map(key)
      const locationKey = (s: string) =>
        ['us', 'usa', 'united states of america'].includes(key(s)) ? 'united states' : key(s)
      const candidates = []
      for (const c of companies) {
        screened++
        if (!c.active || c.host === plan.seed || (plan.hiring && !c.hiring)) continue
        if (
          plan.size &&
          (c.teamSize === undefined || c.teamSize < plan.size.min || c.teamSize > plan.size.max)
        )
          continue
        const labels = [c.industry, c.subindustry, ...c.subindustry.split(' -> '), ...c.tags].map(
          key,
        )
        if (sectors && !sectors.some((sector) => labels.includes(sector))) continue
        const locations = [...c.location.split(/[,;]/), ...c.regions].map(locationKey)
        if (plan.location && !locations.includes(locationKey(plan.location))) continue
        if (seed && !capability && c.industry !== seed.industry) continue
        const common = c.tags.filter((t) => tags.has(key(t)))
        const products = productMatch?.(c) ?? []
        let score = 0
        if (seed) {
          if (!products.length) continue
          score = common.reduce(
            (sum, t) => sum + Math.log(1 + companies.length / (frequencies.get(key(t)) || 1)),
            0,
          )
          if (c.subindustry && c.subindustry === seed.subindustry && c.subindustry !== c.industry)
            score += 3
          const headline = words(c.description)
          for (const term of words(c.description + ' ' + c.product)) {
            const count = termCounts.get(term)
            if (!count) continue
            const weight = Math.log((peers + 1) / (count + 1))
            score += (headline.has(term) ? 1 : 0.35) * weight
          }
        }
        if (plan.jobLocation && locations.includes(locationKey(plan.jobLocation))) score++
        candidates.push({ c, score, products })
      }
      candidates.sort(
        (a, b) => b.score - a.score || a.c.name.localeCompare(b.c.name) || a.c.id - b.c.id,
      )
      const hosts = new Set<string>()
      const pool: { website: string; row: Lead }[] = []
      for (const { c, products } of candidates) {
        if (hosts.has(c.host)) continue
        hosts.add(c.host)
        pool.push({
          website: c.website || c.host,
          row: {
            id: 'yc-' + c.id,
            name: c.name,
            kind: c.subindustry || c.industry,
            market: c.location,
            address: '',
            source: c.source,
            businessWebsite: c.website || 'https://' + c.host,
            organizationSource: seed?.source,
            signal: [
              c.description,
              plan.size && c.teamSize && 'Directory team size: ' + c.teamSize + '.',
              seed &&
                'Shares these product terms with ' + seed.name + ': ' + products.join(', ') + '.',
            ]
              .filter(Boolean)
              .join(' '),
            checked: new Date().toISOString(),
          },
        })
        if (
          pool.length >=
          (plan.contact || plan.hiring || plan.funding
            ? Math.min(200, Math.max(15, plan.limit * 3))
            : plan.limit)
        )
          break
      }
      if (!plan.contact && !plan.hiring && !plan.funding) rows.push(...pool.map((item) => item.row))
      else {
        const deadline = AbortSignal.timeout(20000)
        let checked = 0
        let roundsMatched = 0,
          roundsUnknown = 0
        let vacancies = 0
        let unreadable = 0
        for (let i = 0; i < pool.length && !deadline.aborted && rows.length < plan.limit; i += 5) {
          const batch = pool.slice(i, i + 5)
          const rule = plan.contact
          const matches = await Promise.all(
            batch.map(async ({ website, row }) => {
              if (plan.funding) {
                const evidence = await fundingLookup(
                  row.name,
                  row.businessWebsite!,
                  AbortSignal.any([deadline, AbortSignal.timeout(6500)]),
                ).catch(() => undefined)
                if (!evidence) {
                  roundsUnknown++
                  return
                }
                if (evidence.round.toLowerCase() !== plan.funding.toLowerCase()) return
                roundsMatched++
                row = {
                  ...row,
                  funding: evidence,
                  signal: row.signal + ' Latest published funding round: ' + evidence.round + '.',
                }
              }
              if (plan.hiring) {
                const job = await vacancy(
                  row.source,
                  plan.jobLocation,
                  AbortSignal.any([deadline, AbortSignal.timeout(6000)]),
                ).catch(() => {
                  unreadable++
                  return undefined
                })
                if (!job) return
                vacancies++
                row = {
                  ...row,
                  vacancy: job,
                  signal:
                    row.signal +
                    ' Listed opening: ' +
                    job.title +
                    (job.location ? ' (' + job.location + ')' : '') +
                    '.',
                }
              }
              if (!rule) return row
              const result = await lookup(
                website,
                rule,
                AbortSignal.any([deadline, AbortSignal.timeout(5000)]),
                undefined,
                capability?.offering,
              ).catch(() => undefined)
              return result ? { ...row, ...result, directory: row.source } : undefined
            }),
          )
          checked += batch.length
          for (const match of matches) if (match && rows.length < plan.limit) rows.push(match)
        }
        if (unreadable)
          warnings.push(
            unreadable +
              (unreadable === 1 ? ' job board could' : ' job boards could') +
              ' not be read. Hiring status is unknown for those companies.',
          )
        if (plan.funding)
          warnings.push(
            checked +
              ' company funding checks: ' +
              roundsMatched +
              ' matched, ' +
              roundsUnknown +
              ' unknown.',
          )
        if (rows.length < plan.limit && (!plan.funding || plan.hiring || plan.contact))
          warnings.push(
            plan.hiring
              ? 'Checked ' +
                  checked +
                  ' candidates for job openings. ' +
                  vacancies +
                  ' had a listed opening matching the brief. ' +
                  rows.length +
                  (rows.length === 1
                    ? ' company met all requirements.'
                    : ' companies met all requirements.')
              : 'Checked ' +
                  checked +
                  ' candidates for published contacts. ' +
                  rows.length +
                  ' matched the requested channels.',
          )
      }
    }
  } catch {
    warnings.push('Startup directory unavailable.')
  }
  return {
    mode: 'web' as const,
    criteria: {
      market: plan.location || '',
      category: 'YC startup directory',
      contact: plan.contact
        ? { either: 'Email or phone', both: 'Email and phone', email: 'Email', phone: 'Phone' }[
            plan.contact
          ]
        : 'Any',
    },
    screened,
    rows,
    sources: [],
    warnings,
  }
}
