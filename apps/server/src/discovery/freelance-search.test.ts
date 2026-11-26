import { it, expect } from 'vitest'
import { fitsFreelance, freelanceBrief } from './freelance-brief.js'
import { freelanceSearch } from './freelance-search.js'
it('keeps work type, service, location and contact constraints in customer briefs', () => {
  const strict = freelanceBrief(
    'Find 5 clients looking to hire a remote freelance web designer with a public email',
  )!
  expect(strict).toEqual({
    limit: 5,
    open: false,
    remote: true,
    web: true,
    service: 'design',
    email: true,
  })
  expect(
    fitsFreelance(strict, 'Freelance web designer', 'We need a designer.', 'Remote', false),
  ).toBe(true)
  expect(
    fitsFreelance(
      strict,
      'Freelance web developer',
      'We need a developer with design experience.',
      'Remote',
      false,
    ),
  ).toBe(false)
  expect(
    fitsFreelance(
      strict,
      'Freelance web designer',
      'Remote onboarding only. The role is onsite.',
      '',
      false,
    ),
  ).toBe(false)
  expect(fitsFreelance(strict, 'Brand designer', 'Rebrand a packaging line.', 'Remote', true)).toBe(
    false,
  )
  expect(freelanceBrief('Find 5 remote freelance design projects in Paris')).toBeUndefined()
  expect(
    freelanceBrief('Find 5 remote freelance design projects with email and phone'),
  ).toBeUndefined()
})
it('retains the successful source and reports a failed board', async () => {
  const plan = freelanceBrief('Find freelance projects')!
  const r = await freelanceSearch(
    plan,
    AbortSignal.timeout(1000),
    async () => {
      throw Error('offline')
    },
    async () => ({
      mode: 'web',
      criteria: { market: '', contact: '', category: '' },
      screened: 2,
      rows: [
        {
          id: 'wp',
          name: 'Local studio',
          source: 'https://example.org/proj',
          signal: 'project',
          checked: '',
          kind: 'project',
          market: '',
          address: '',
        },
      ],
      warnings: [],
      sources: [],
    }),
  )
  expect(r.rows.map((x) => x.id)).toEqual(['wp'])
  expect(r.screened).toBe(2)
  expect(r.warnings).toContain('Public forums did not finish.')
})

it('only counts a buyer once when it disappears and returns across three watchlist runs', async () => {
  const { vi } = await import('vitest')
  vi.stubEnv('BRIEFAVANE_DB', ':memory:')
  const { default: fastify } = await import('fastify')
  const { leadRoutes } = await import('../leads/lead.routes.js')
  const app = fastify()
  const batches = [['a'], ['b'], ['a', 'b', 'c']]
  try {
    leadRoutes(app, async () => ({
      mode: 'web' as const,
      criteria: { market: '', category: 'Projects', contact: 'Any' },
      screened: 3,
      warnings: [],
      sources: [],
      rows: batches.shift()!.map((id) => ({
        id,
        name: id,
        source: 'https://example.org/' + id,
        signal: '',
        checked: '',
        kind: 'project',
        market: '',
        address: '',
      })),
    }))
    const first = await app.inject({
      method: 'POST',
      url: '/api/watchlists',
      payload: { mode: 'web', prompt: 'Find freelance projects' },
    })
    expect(first.statusCode).toBe(200)
    const cookie = String(first.headers['set-cookie']).split(';')[0]
    const rerun = () =>
      app.inject({
        method: 'POST',
        url: '/api/watchlists',
        headers: { cookie },
        payload: { watchId: first.json().id },
      })
    expect(first.json().newCount).toBe(1)
    expect((await rerun()).json().newCount).toBe(1)
    const third = (await rerun()).json()
    expect(third.leadIds).toEqual(['a', 'b', 'c'])
    expect(third.newCount).toBe(1)
  } finally {
    await app.close()
    vi.unstubAllEnvs()
  }
})

it('expands freshness only when the user chooses it and preserves the original contact and work requirements', async () => {
  const empty = async () => ({
    mode: 'web' as const,
    criteria: { market: '', category: '', contact: '' },
    rows: [],
    screened: 0,
    sources: [],
    warnings: [],
  })
  const initial = freelanceBrief(
    'Find 5 clients looking to hire a remote freelance web designer with a public email',
  )!
  const result = await freelanceSearch(initial, AbortSignal.timeout(1000), empty, empty, empty)
  const amended = freelanceBrief(result.expandedBrief!)!
  expect(amended).toEqual({ ...initial, open: true })
  expect(
    (await freelanceSearch(amended, AbortSignal.timeout(1000), empty, empty, empty)).expandedBrief,
  ).toBeUndefined()
})

it('remembers Reddit thread IDs across empty runs, changed URL slugs and source failures', async () => {
  const { vi } = await import('vitest')
  vi.stubEnv('BRIEFAVANE_DB', ':memory:')
  const { default: fastify } = await import('fastify')
  const { leadRoutes } = await import('../leads/lead.routes.js')
  const app = fastify()
  const batches = [['abc/first', 'abc/duplicate'], [], null, ['abc/changed', 'xyz/new']]
  leadRoutes(app, async () => {
    const posts = batches.shift()
    return {
      mode: 'web' as const,
      criteria: { market: '', category: 'Reddit posts', contact: 'Any' },
      screened: posts?.length ?? 0,
      rows: [],
      warnings: posts?.length
        ? []
        : [
            posts === null
              ? 'Reddit community index unavailable.'
              : 'No matching Reddit posts found in the public search index.',
          ],
      sources: (posts ?? []).map((slug) => ({
        title: slug,
        url: 'https://www.reddit.com/r/desk/comments/' + slug + '/',
        description: 'Indexed post',
      })),
    }
  })
  try {
    const create = await app.inject({
      method: 'POST',
      url: '/api/watchlists',
      payload: { mode: 'web', prompt: 'Find Reddit buying requests for standing desks' },
    })
    expect(create.statusCode).toBe(200)
    expect(create.json().newCount).toBe(1)
    expect(create.json().leadIds).toEqual([])
    const cookie = String(create.headers['set-cookie']).split(';')[0]
    const run = () =>
      app.inject({
        method: 'POST',
        url: '/api/watchlists',
        headers: { cookie },
        payload: { watchId: create.json().id },
      })
    expect((await run()).json().newCount).toBe(0)
    expect((await run()).statusCode).toBe(400)
    const last = (await run()).json()
    expect(last.newCount).toBe(1)
    expect(
      last.discussions.filter((p: { fresh: boolean }) => p.fresh).map((p: { id: string }) => p.id),
    ).toEqual(['reddit-xyz'])
  } finally {
    await app.close()
    vi.unstubAllEnvs()
  }
})
