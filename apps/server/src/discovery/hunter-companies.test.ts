import { expect, it, vi } from 'vitest'
import { hunterCompanies, hunterCompanyPlan, rankHunterCompanies } from './hunter-companies.js'
import { sectorStaff, sectorStaffBrief } from './sector-staff.js'

it('uses the connected directory for company candidates and verifies a role independently', async () => {
  const plan = sectorStaffBrief('List heads of marketing at fintech companies in London')!
  const filter = hunterCompanyPlan(plan)!
  expect(filter).toEqual({
    headquarters_location: { include: [{ city: 'London', country: 'GB' }] },
    keywords: { include: ['fintech'], match: 'all' },
    limit: 40,
  })
  expect(hunterCompanyPlan({ ...plan, startupsOnly: true })).toBeUndefined()
  expect(hunterCompanyPlan({ ...plan, funding: 'Series A' })).toBeUndefined()
  expect(hunterCompanyPlan({ ...plan, size: { min: 40, max: 75 } })).toBeUndefined()
  expect(hunterCompanyPlan({ ...plan, size: { min: 11, max: 200 } })?.headcount).toEqual([
    '11-50',
    '51-200',
  ])
  const data = [
    { organization: 'Example fintech', domain: 'example.org' },
    { organization: 'Duplicate', domain: 'www.example.org' },
    { organization: 'Invalid', domain: '127.0.0.1' },
  ]
  const request: typeof fetch = vi.fn(async (input, init) => {
    expect(input).toBe('https://api.hunter.io/v2/discover')
    expect(init?.method).toBe('POST')
    expect(new Headers(init?.headers).get('X-API-KEY')).toBe('fixture')
    expect(JSON.parse(String(init?.body))).toEqual(filter)
    return Response.json({ data, meta: { filters: filter } })
  })
  const dir = (signal: AbortSignal) => hunterCompanies(filter, 'London', 'fixture', signal, request)
  const employer = {
    id: 'company',
    name: 'Example fintech',
    kind: 'Fintech',
    market: 'London',
    source: 'https://example.org',
    businessWebsite: 'https://example.org',
    signal: '',
    address: '',
    checked: '',
  }
  const empty = {
    mode: 'web' as const,
    criteria: { market: 'London', category: 'Fintech', contact: 'Any' },
    screened: 0,
    warnings: [],
    rows: [],
    sources: [],
  }
  const staff = vi.fn(async () => ({
    ...empty,
    screened: 1,
    rows: [
      {
        ...employer,
        id: 'person',
        name: 'Dana Cole',
        kind: 'Head of Marketing',
        source: 'https://example.org/team',
      },
    ],
  }))
  const result = await sectorStaff(
    { ...plan, additionalEmployers: dir },
    AbortSignal.timeout(1000),
    undefined,
    async () => empty,
    staff,
    async () => [],
  )
  expect(staff).toHaveBeenCalledTimes(1)
  expect(result.employerChecks).toMatchObject({
    discovered: 1,
    additionalCandidates: 1,
    checked: 1,
    named: 1,
  })
  expect(result.rows).toMatchObject([
    {
      name: 'Dana Cole',
      source: 'https://example.org/team',
      employerDomain: 'example.org',
      organizationSource: 'https://hunter.io/discover',
    },
  ])
  await expect(
    hunterCompanies(filter, 'London', 'fixture', AbortSignal.timeout(1000), async () =>
      Response.json({ data, meta: { filters: { keywords: filter.keywords } } }),
    ),
  ).rejects.toThrow('could not confirm')
})

it('moves companies with the requested department ahead and keeps candidates with missing counts', async () => {
  const companies = ['one', 'two', 'three'].map((name) => ({
    name,
    businessWebsite: 'https://' + name + '.example',
    market: 'London',
    source: 'https://hunter.io/discover',
    kind: 'Hunter Discover company match',
  }))
  const request: typeof fetch = vi.fn(async (input) => {
    const url = new URL(String(input))
    const domain = url.searchParams.get('domain')
    expect(url.pathname).toBe('/v2/email-count')
    expect(url.searchParams.get('type')).toBe('personal')
    if (domain === 'one.example') return new Response(null, { status: 503 })
    return Response.json({
      data: { department: { marketing: domain === 'two.example' ? 4 : 12 } },
      meta: { params: { domain: domain === 'three.example' ? 'different.example' : domain } },
    })
  })
  const ranked = await rankHunterCompanies(
    companies,
    'head of marketing',
    'fixture',
    AbortSignal.timeout(1000),
    request,
  )
  expect(ranked.map((company) => company.name)).toEqual(['two', 'one', 'three'])
  expect(request).toHaveBeenCalledTimes(3)
})

it('checks provider candidates promptly when a public directory already has a backlog', async () => {
  const plan = sectorStaffBrief('List heads of marketing at fintech companies in London')!
  const company = (n: number) => ({
    id: String(n),
    name: 'Company ' + n,
    kind: 'Fintech',
    market: 'London',
    source: 'https://directory.example/company/' + n,
    businessWebsite: 'https://co' + n + '.example',
    signal: '',
    address: '',
    checked: '',
  })
  const publicRows = Array.from({ length: 20 }, (_, n) => company(n))
  const empty = {
    mode: 'web' as const,
    criteria: { market: 'London', category: 'Fintech', contact: 'Any' },
    screened: 0,
    warnings: [],
    rows: [],
    sources: [],
  }
  let ready!: () => void
  const readyPromise = new Promise<void>((resolve) => {
    ready = resolve
  })
  let release!: () => void
  const waitForProvider = new Promise<void>((resolve) => {
    release = resolve
  })
  const checked: string[] = []
  const staff = async ({ address }: { address: string }) => {
    checked.push(address)
    if (checked.length === 3) ready()
    if (checked.length <= 3) await waitForProvider
    return empty
  }
  const run = sectorStaff(
    {
      ...plan,
      additionalEmployers: async () => {
        await readyPromise
        return [company(99), company(19)]
      },
    },
    AbortSignal.timeout(1000),
    undefined,
    async () => ({ ...empty, rows: publicRows }),
    staff,
    async () => [],
  )
  await readyPromise
  // Let the provider enqueue while all three workers finish their original calls.
  await new Promise<void>((resolve) => setImmediate(resolve))
  release()
  const result = await run
  expect(checked.indexOf(company(99).businessWebsite)).toBeLessThan(5)
  expect(checked.indexOf(company(19).businessWebsite)).toBeLessThan(8)
  expect(new Set(checked).size).toBe(21)
  expect(result.employerChecks).toMatchObject({
    discovered: 21,
    additionalCandidates: 2,
    checked: 21,
  })
})
