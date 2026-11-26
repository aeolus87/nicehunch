import { it, expect } from 'vitest'
import { hiringPostBrief, hiringPosts } from './hacker-news.js'
it('uses recent employer posts, excludes anonymous posts and replies, and preserves tech and contact requirements', async () => {
  const now = Date.parse('2026-11-15')
  const thread = {
    objectID: '42',
    author: 'whoishiring',
    title: 'Ask HN: Who is hiring? (November 2026)',
    created_at: '2026-11-02',
  }
  const hit = {
    objectID: '43',
    author: 'a',
    created_at: '2026-11-05',
    parent_id: 42,
    comment_text: 'Fox | Engineer<p>We use Rust. Apply: team@fox.dev',
  }
  const read = async (p: URLSearchParams) =>
    p.get('tags')?.startsWith('story,')
      ? [thread]
      : [
          { ...hit, comment_text: '*Confidential startup | Engineer<p>Rust jobs@hidden.dev' },
          { ...hit, parent_id: 43 },
          { ...hit, comment_text: 'Fox | Rust engineer<p>Apply online' },
          { ...hit, comment_text: 'Fox | Trust analyst<p>team@fox.dev' },
          hit,
          { ...hit, objectID: '44' },
        ]
  const plan = hiringPostBrief('Find 5 HN hiring posts mentioning Rust with a public email')!
  const result = await hiringPosts(plan, AbortSignal.timeout(100), read, now)
  expect(result.rows.map((r) => [r.name, r.email, r.source])).toEqual([
    ['Fox', 'team@fox.dev', 'https://news.ycombinator.com/item?id=43'],
  ])
  expect(
    (await hiringPosts(plan, AbortSignal.timeout(100), read, now + 60 * 86400000)).rows,
  ).toEqual([])
  expect(hiringPostBrief('Find 5 HN hiring posts with public email and phone')).toBeUndefined()
})

it('keeps recent buyer requests distinct from discussion and skips old, promotional and duplicate-author posts', async () => {
  const { hnDiscussionBrief, hnDiscussions } = await import('./hacker-news.js')
  const now = Date.parse('2026-11-26')
  const hit = {
    objectID: '11',
    author: 'lea',
    created_at: '2026-11-20',
    title: 'Ask HN: Which standing desk should I buy?',
  }
  const plan = hnDiscussionBrief('Find 5 recent HN buying requests for standing desks')!
  const found = await hnDiscussions(
    plan,
    AbortSignal.timeout(100),
    async (params) => {
      expect(params.get('tags')).toBe('ask_hn')
      return [
        hit,
        { ...hit, objectID: '12' },
        { ...hit, objectID: '13', author: 'seller', title: 'Standing desks for sale' },
        { ...hit, objectID: '14', author: 'prior', created_at: '2024-03-11' },
      ]
    },
    now,
  )
  expect(found.rows.map((r) => [r.name, r.source])).toEqual([
    ['lea', 'https://news.ycombinator.com/item?id=11'],
  ])
  expect(hnDiscussionBrief('Find 5 HN posts about desks with a public email')).toBeUndefined()
})
it('uses available buyer posts when the other forum fails and preserves attribution', async () => {
  const { socialBuyers, socialBuyerBrief } = await import('./social-buyers.js')
  const plan = socialBuyerBrief(
    'Find 5 recent buying requests for standing desks on Reddit and Hacker News',
  )!
  expect(plan.topic).toBe('standing desks')
  const sample = {
    title: 'Which standing desk should I buy?',
    description: '',
    url: 'https://www.reddit.com/r/StandingDesk/comments/a12/',
    forumRequest: {
      title: 'Which standing desk should I buy?',
      author: 'mira',
      forum: 'Reddit',
      postedAt: '2026-11-22',
    },
  }
  const result = await socialBuyers(
    plan,
    AbortSignal.timeout(100),
    async () => [sample, { ...sample, url: 'https://www.reddit.com/r/StandingDesk/comments/b12/' }],
    async () => {
      throw Error('Unavailable')
    },
  )
  expect(result.rows.map((r) => r.name)).toEqual(['mira'])
  expect(result.warnings).toHaveLength(1)
})

it('preserves check dates during an index outage, expires fallback, and accepts an authoritative empty refresh', async () => {
  const { socialBuyers } = await import('./social-buyers.js')
  const now = Date.parse('2026-11-26T12:00:00Z')
  const sample = {
    title: 'Which standing desk should I buy?',
    description: '',
    url: 'https://www.reddit.com/r/StandingDesk/comments/a12/',
    forumRequest: {
      title: 'Which standing desk should I buy?',
      author: 'mira',
      forum: 'Reddit',
      postedAt: new Date(now - 10000).toISOString(),
    },
  }
  const plan = { topic: 'standing desks', limit: 5 }
  const snapshots = new Map()
  const hn = async () => ({
    mode: 'web' as const,
    criteria: { market: '', category: '', contact: '' },
    rows: [],
    sources: [],
    warnings: [],
    screened: 0,
  })
  const unavailable = async () => {
    throw Error('Unavailable')
  }
  const run = (time: number, read: () => Promise<(typeof sample)[]>, topic = plan.topic) =>
    socialBuyers({ ...plan, topic }, AbortSignal.timeout(500), read, hn, time, snapshots)
  const fresh = await run(now, async () => [sample])
  const repeated = await run(now + 1000, unavailable)
  expect(repeated.rows).toEqual(fresh.rows)
  expect(repeated.cachedSources).toEqual([
    { forum: 'Reddit', posts: 1, checked: new Date(now).toISOString() },
  ])
  expect(repeated.screened).toBe(0)
  expect((await run(now + 1000, unavailable, 'other')).rows).toEqual([])
  expect((await run(now + 16 * 60000, unavailable)).rows).toEqual([])
  await run(now + 2000, async () => [])
  expect((await run(now + 3000, unavailable)).rows).toEqual([])
})

it('finds employers by role and hiring location, and qualifies the contact in its hiring context', async () => {
  const { hiringEmployerBrief } = await import('./hacker-news.js')
  const plan = hiringEmployerBrief(
    'Find 5 companies hiring software engineers in New York with a public email',
  )!
  const thread = {
    objectID: '42',
    author: 'whoishiring',
    created_at: '2026-11-02',
    title: 'Ask HN: Who is hiring? (November 2026)',
  }
  const texts = [
    'Foo | Backend Engineer | NYC<p>Email us at team@foo.dev',
    'Foo | Backend Engineer | NYC<p>Email us at team@foo.dev',
    'Other | DevOps Engineer | NYC<p>Our software engineers like it. Email us at hiring@other.dev',
    'Wrong | Backend Engineer | Boston<p>We have customers in New York. Email us at hi@wrong.dev',
    'Ads | Backend Engineer | NYC<p>Our investor is info@fund.dev',
    'Body | NYC<p>We’re hiring our first dedicated full-stack engineer to own the product stack.<p>Email jobs@body.dev',
    'Bullets | NYC<p>We are hiring for:<p>* Backend Roles | Software Engineer<p>Email jobs@bullets.dev',
    'Elsewhere | NYC<p>We are hiring a software engineer in Seattle.<p>Email jobs@elsewhere.dev',
    'Skip | Backend Engineer | NYC<p>Do not contact jobs@skip.dev',
  ]
  const result = await hiringPosts(
    plan,
    AbortSignal.timeout(100),
    async (p) =>
      p.get('tags')?.startsWith('story,')
        ? [thread]
        : texts.map((comment_text, i) => ({
            objectID: String(i + 100),
            author: 'hiring',
            parent_id: 42,
            created_at: '2026-11-05',
            comment_text,
          })),
    Date.parse('2026-11-10'),
  )
  expect(result.rows.map((r) => [r.name, r.market, r.email])).toEqual([
    ['Foo', 'New York', 'team@foo.dev'],
    ['Body', 'New York', 'jobs@body.dev'],
    ['Bullets', 'New York', 'jobs@bullets.dev'],
  ])
  expect(result.watchlistReady).toBe(true)
})

it('preserves hiring brief rules across word order and rejects conflicting constraints', async () => {
  const { hiringEmployerBrief: plan } = await import('./hacker-news.js')
  const expected = plan('Find 4 companies hiring product managers in Cape Town with a public email')
  expect(expected).toMatchObject({
    limit: 4,
    city: 'Cape Town',
    role: 'product manager',
    email: true,
  })
  for (const brief of [
    'Get me 4 Cape Town businesses recruiting product managers with an email address',
    'Which companies in Cape Town are looking for product managers? Show me 4 with an email.',
    'List 4 employers in Cape Town hiring product managers, including a published email address.',
  ])
    expect(plan(brief)).toEqual(expected)
  for (const brief of [
    'List 4 London companies hiring product managers in Paris',
    'Find 4 companies hiring product managers in London with email and phone',
    'Find 4 London companies hiring product managers. Give me 2 with email',
    'Find 4 companies hiring remote product managers in London',
  ])
    expect(plan(brief)).toBeUndefined()
})
