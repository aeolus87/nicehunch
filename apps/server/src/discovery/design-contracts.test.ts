import { expect, it } from 'vitest'
import { designContracts, designLead } from './design-contracts.js'
import { freelanceBrief } from './freelance-brief.js'
const now = Date.parse('2026-11-26T12:00:00Z')
const job = {
  name: 'Studio',
  title: 'Brand Designer (Contract)',
  location: 'Remote US',
  posted: '2026-09-01',
  url: 'https://jobs.example.org/1',
  contract: true,
  remote: true,
  description: 'Design client brands.',
}
it('separates newly posted work from still-listed work, respecting email, format and role constraints', () => {
  const open = freelanceBrief('Find 5 open remote freelance design projects')!
  expect(designLead(job, open, now)?.market).toBe('Remote US')
  expect(designLead(job, { ...open, open: false }, now)).toBeUndefined()
  for (const change of [
    { contract: false },
    { remote: false },
    { title: 'Curriculum Designer' },
    { description: 'Join our talent pool' },
    { deadline: '2026-11-01' },
    { posted: '2027-01-01' },
  ]) {
    expect(designLead({ ...job, ...change }, open, now)).toBeUndefined()
  }
  expect(
    designLead(
      { ...job, description: 'Need accommodation? Email hr@example.org.' },
      { ...open, email: true },
      now,
    ),
  ).toBeUndefined()
  expect(
    designLead(
      { ...job, description: 'Send your portfolio to art@example.org.' },
      { ...open, email: true },
      now,
    )?.email,
  ).toBe('art@example.org')
})
it('keeps the specific Lever contract and rejects the adjacent permanent position and a mismatched application link', async () => {
  const plan = freelanceBrief('Find 5 recent remote freelance design projects')!
  const listing = (id: string) => ({
    id,
    text: 'Senior Designer (Contract)',
    descriptionPlain:
      'This is a freelance contract role, open to fully remote candidates in the United States.',
    categories: { location: 'Remote, Eastern Time Zone Required', commitment: 'Full-time' },
    workplaceType: 'remote',
    createdAt: now - 1000000,
    hostedUrl: 'https://jobs.lever.co/princeton10/' + id,
    applyUrl: 'https://jobs.lever.co/princeton10/' + id + '/apply',
  })
  const results = await designContracts(
    plan,
    AbortSignal.timeout(1000),
    async (url) =>
      url.hostname === 'api.lever.co'
        ? url.pathname.endsWith('princeton10')
          ? [
              listing('a'),
              { ...listing('b'), text: 'Senior Designer' },
              { ...listing('c'), applyUrl: 'https://elsewhere.example/apply' },
            ]
          : []
        : { jobs: [] },
    now,
  )
  expect(results.rows.map((x) => [x.name, x.vacancy?.url])).toEqual([
    ['Princeton10', 'https://jobs.lever.co/princeton10/a/apply'],
  ])
  expect(results.rows[0].signal).toContain('United States')
})
