import { limited } from './public-page.js'

const markets = new Map([
  ['toronto', { city: 'Toronto', country: 'CA' }],
  ['vancouver', { city: 'Vancouver', country: 'CA' }],
  ['montreal', { city: 'Montreal', country: 'CA' }],
  ['london', { city: 'London', country: 'GB' }],
  ['manchester', { city: 'Manchester', country: 'GB' }],
  ['new york', { city: 'New York', country: 'US', state: 'NY' }],
  ['san francisco', { city: 'San Francisco', country: 'US', state: 'CA' }],
  ['boston', { city: 'Boston', country: 'US', state: 'MA' }],
  ['sydney', { city: 'Sydney', country: 'AU' }],
  ['melbourne', { city: 'Melbourne', country: 'AU' }],
  ['singapore', { country: 'SG' }],
])
const sizes = ['1-10', '11-50', '51-200', '201-500', '501-1000', '1001-5000', '5001-10000']

export function hunterCompanyPlan(plan: {
  sector: string
  location: string
  size?: { min: number; max: number }
  startupsOnly?: boolean
  funding?: string
}) {
  const location = markets.get(plan.location.toLowerCase())
  if (!location || !plan.sector || plan.startupsOnly || plan.funding) return
  const headcount =
    plan.size &&
    sizes.filter((range) => {
      const [min, max] = range.split('-').map(Number)
      return min >= plan.size!.min && max <= plan.size!.max
    })
  if (headcount) {
    const [lower] = headcount[0]?.split('-') ?? []
    const [, upper] = headcount.at(-1)?.split('-') ?? []
    if (Number(lower) !== plan.size!.min || Number(upper) !== plan.size!.max) return
  }
  return {
    headquarters_location: { include: [location] },
    keywords: { include: [plan.sector], match: 'all' },
    ...(headcount && { headcount }),
    limit: 40,
  }
}

type Filter = NonNullable<ReturnType<typeof hunterCompanyPlan>>

export async function hunterCompanies(
  filter: Filter,
  market: string,
  key: string,
  signal: AbortSignal,
  request = fetch,
) {
  const response = await request('https://api.hunter.io/v2/discover', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-KEY': key },
    body: JSON.stringify(filter),
    redirect: 'error',
    signal,
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw Error('Hunter company discovery unavailable.')
  }
  const result = JSON.parse(await limited(response, 180000))
  const applied = result.meta?.filters
  const location = filter.headquarters_location.include[0]
  if (
    applied?.headquarters_location?.include?.length !== 1 ||
    !applied.headquarters_location.include.some((item: Record<string, string>) =>
      Object.entries(location).every(
        ([key, value]) => item[key]?.toLowerCase() === value.toLowerCase(),
      ),
    ) ||
    applied.keywords?.include?.length !== 1 ||
    applied.keywords.include[0]?.toLowerCase() !== filter.keywords.include[0].toLowerCase() ||
    (filter.headcount &&
      (applied.headcount?.length !== filter.headcount.length ||
        !filter.headcount.every((range) => applied.headcount.includes(range)))) ||
    !Array.isArray(result.data)
  )
    throw Error('Hunter could not confirm all company filters.')

  const seen = new Set<string>()
  return result.data.slice(0, filter.limit).flatMap((item: Record<string, unknown>) => {
    if (typeof item?.domain !== 'string' || typeof item.organization !== 'string') return []
    const domain = item.domain.toLowerCase().replace(/^www\./, '')
    const name = item.organization.trim()
    if (
      !name ||
      name.length > 180 ||
      domain.length > 253 ||
      seen.has(domain) ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)
    )
      return []
    seen.add(domain)
    return [
      {
        name,
        market,
        kind: 'Hunter Discover company match',
        source: 'https://hunter.io/discover',
        businessWebsite: 'https://' + domain,
      },
    ]
  })
}

type Company = Awaited<ReturnType<typeof hunterCompanies>>[number]

export async function rankHunterCompanies(
  companies: Company[],
  role: string,
  key: string,
  signal: AbortSignal,
  request = fetch,
) {
  const department = /\b(?:marketing|growth)\b/i.test(role)
    ? 'marketing'
    : /\bsales\b/i.test(role)
      ? 'sales'
      : /\bproduct\b/i.test(role)
        ? 'product'
        : /\bsoftware\b/i.test(role)
          ? 'it'
          : undefined
  if (!department || companies.length < 2 || signal.aborted) return companies

  const deadline = AbortSignal.any([signal, AbortSignal.timeout(2500)])
  const scores = new Map<string, number>()
  const pending = companies.slice(0, 12)
  await Promise.all(
    Array.from({ length: Math.min(4, pending.length) }, async () => {
      while (!deadline.aborted) {
        const company = pending.shift()
        if (!company) return
        const domain = new URL(company.businessWebsite).hostname
        const url = new URL('https://api.hunter.io/v2/email-count')
        url.search = new URLSearchParams({ domain, type: 'personal' }).toString()
        try {
          const response = await request(url, {
            headers: { 'X-API-KEY': key },
            redirect: 'error',
            signal: deadline,
          })
          if (!response.ok) {
            await response.body?.cancel()
            if ([401, 403, 429].includes(response.status)) pending.length = 0
            continue
          }
          const result = JSON.parse(await limited(response, 32000))
          const count = result.data?.department?.[department]
          if (result.meta?.params?.domain === domain && Number.isSafeInteger(count) && count > 0)
            scores.set(company.businessWebsite, count)
        } catch {
          // The company remains a candidate when the department count is unavailable.
        }
      }
    }),
  )
  return [...companies].sort(
    (a, b) => (scores.get(b.businessWebsite) ?? 0) - (scores.get(a.businessWebsite) ?? 0),
  )
}
