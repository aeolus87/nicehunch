import { clinicCriteria, meetsContact } from '@briefavane/core'
import { it, expect, vi } from 'vitest'
import Fastify from 'fastify'
import { networkListings } from '../discovery/practice-network.js'
import { socialWebsiteTags } from '../discovery/clinic-listing.js'
it('reads a practice website field and ignores footer socials, ambiguous sites and unrelated contacts', () => {
  const base = new URL(
    'https://airflowdentalspa.com.au/practice/australia-1/new-south-wales/bondi-junction/',
  )
  const html =
    '<div class="geodir-post"><a href="' +
    base.href +
    'example/">Example Surgery</a><div class="geodir-field-website"><a href="https://www.facebook.com/examplesurgery/">Website</a></div><div class="geodir-field-phone">Phone: (02) 9386 1234</div><div class="geodir-field-email">Email: hello<!-- -->@example.org</div></div>'
  expect(networkListings(html, base).candidates[0]).toMatchObject({
    name: 'Example Surgery',
    tags: { website: 'https://www.facebook.com/examplesurgery/', email: 'hello@example.org' },
  })
  expect(networkListings(html.replace('geodir-field-website', 'footer'), base).candidates).toEqual(
    [],
  )
  const ownSite = html
    .replace('https://www.facebook.com/examplesurgery/', 'https://example.org')
    .replace('geodir-field-phone"', 'geodir-field-phone_number"')
  expect(networkListings(ownSite, base, true).candidates).toHaveLength(0)
  expect(networkListings(ownSite, base, true, true).candidates[0].tags.phone).toContain('9386')
  const link = (url: string) => '<a logger_field="schurl" data="' + url + '">Website</a>'
  expect(
    socialWebsiteTags(link('https://facebook.com/example') + link('https://example.org')),
  ).toBeUndefined()
})
it('resumes one search per workspace, skips saved and duplicate contacts, and stops at the target', async () => {
  vi.stubEnv('BRIEFAVANE_DB', ':memory:')
  const { targetRoutes } = await import('./target.routes.js')
  const server = Fastify()
  try {
    const source = 'https://example.org/clinic'
    const row = (id: string, phone: string) => ({
      id,
      name: id,
      phone,
      email: id + '@example.org',
      checked: 'today',
      kind: 'clinic',
      market: 'Sydney',
      address: '',
      signal: '',
      source,
    })
    const saved = row('saved', '0291112222'),
      first = row('first', '0291113333'),
      second = row('second', '0291114444')
    const discover = vi.fn(async (index: number) => ({
      rows: index ? [second] : [saved, first, { ...first, id: 'alias' }],
      reviews: [],
      suburb: 'Sydney',
      scope: 'Sydney',
      inspected: 6,
      warnings: [],
      nextArea: 'Parramatta',
      totalAreas: 8,
    }))
    targetRoutes(server, discover)
    const start = await server.inject({
      method: 'POST',
      url: '/api/targets',
      payload: { target: 2 },
    })
    const cookie = start.cookies[0]
    const headers = { cookie: cookie.name + '=' + cookie.value }
    const id = start.json().id
    const { session } = await import('../users/user.services.js')
    const { getWorkspace, saveWorkspace } = await import('../users/user.repository.js')
    const ws = session(headers.cookie).id,
      state = getWorkspace(ws)
    state.leads = [{ id: 'saved', snapshot: saved, status: 'Shortlisted', notes: '' }]
    saveWorkspace(ws, state)
    const step = (cursor: number) =>
      server.inject({
        method: 'POST',
        url: '/api/targets/' + id + '/step',
        payload: { cursor },
        headers,
      })
    const progress = await Promise.all([step(0), step(0)])
    expect(progress[0].json().rows.map((r: typeof first) => r.id)).toEqual(['first'])
    expect(discover).toHaveBeenCalledTimes(1)
    const resume = await server.inject({
      method: 'POST',
      url: '/api/targets',
      headers,
      payload: { target: 2 },
    })
    expect(resume.json().cursor).toBe(1)
    expect((await step(1)).json()).toMatchObject({
      done: true,
      rows: [{ id: 'first' }, { id: 'second' }],
    })
    await step(2)
    expect(discover).toHaveBeenCalledTimes(2)
    expect(getWorkspace(ws).searches).toHaveLength(1)
    const other = await server.inject({
      method: 'POST',
      url: '/api/targets/' + id + '/step',
      payload: { cursor: 1 },
    })
    expect(other.statusCode).toBe(404)
  } finally {
    await server.close()
    vi.unstubAllEnvs()
  }
})

it('uses each requested contact rule and applies website verification only for an explicit exclusion', () => {
  const contacts = [
    { email: 'hello@example.org' },
    { phone: '0291234567' },
    { email: 'team@example.org', phone: '0298765432' },
    {},
  ]
  for (const [phrase, count] of [
    ['email or phone', 3],
    ['phone/email', 3],
    ['both email and phone', 1],
    ['email', 2],
    ['phone', 2],
  ] as const) {
    const plan = clinicCriteria('Find 20 Sydney dentists with ' + phrase)!
    expect(plan.noSite).toBe(false)
    expect(contacts.filter((row) => meetsContact(row, plan.contact))).toHaveLength(count)
    expect(
      clinicCriteria('Find 20 Sydney dentists without their own website with ' + phrase),
    ).toEqual({ ...plan, noSite: true })
  }
  expect(clinicCriteria('Find 20 Sydney dentists with email offering implants')).toBeUndefined()
  expect(clinicCriteria('Find 20 Melbourne dentists with phone')).toBeUndefined()
})

it('adds a newly found profile to the same saved person on a repeat search', async () => {
  vi.stubEnv('BRIEFAVANE_DB', ':memory:')
  const { leadRoutes } = await import('./lead.routes.js')
  const app = Fastify()
  const row = {
    id: 'staff-test',
    name: 'Robin Hill',
    kind: 'VP Marketing',
    source: 'https://example.org/team',
    checked: '2026-11-25',
    signal: '',
    market: '',
    address: '',
  }
  const profile = {
    url: 'https://www.linkedin.com/in/robin-hill/',
    employerDomain: 'example.org',
    source: 'https://directory.example/company/example',
  }
  let runs = 0
  try {
    leadRoutes(app, async () => ({
      mode: 'web' as const,
      criteria: { market: '', category: 'Staff', contact: 'Any' },
      screened: 1,
      sources: [],
      warnings: [],
      rows: [runs++ === 0 ? row : { ...row, checked: '2026-11-26', professionalProfile: profile }],
    }))
    const query = { mode: 'web', prompt: 'Find VP Marketing at example.org' }
    const first = await app.inject({ method: 'POST', url: '/api/search', payload: query })
    const headers = { cookie: String(first.headers['set-cookie']).split(';')[0] }
    await app.inject({ method: 'POST', url: '/api/leads', headers, payload: { ids: [row.id] } })
    await app.inject({
      method: 'PATCH',
      url: '/api/leads/' + row.id,
      headers,
      payload: { status: 'Replied', notes: 'Follow up Tuesday' },
    })
    await app.inject({ method: 'POST', url: '/api/search', headers, payload: query })
    const saved = (await app.inject({ method: 'GET', url: '/api/leads', headers })).json()
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({
      source: row.source,
      checked: row.checked,
      notes: 'Follow up Tuesday',
      status: 'Replied',
      professionalProfile: { ...profile, checked: '2026-11-26' },
    })
  } finally {
    await app.close()
    vi.unstubAllEnvs()
  }
})

it('saves fresh phone-only and email-only clinics without treating a missing channel as a duplicate', async () => {
  vi.stubEnv('BRIEFAVANE_DB', ':memory:')
  const { leadRoutes } = await import('./lead.routes.js')
  const server = Fastify()
  const base = {
    name: 'Dental clinic',
    kind: 'Dentist',
    market: 'Sydney',
    address: '',
    checked: '2026-11-26',
    signal: '',
    source: 'https://example.org',
    websitePresence: 'No standalone site found',
  }
  const rows = [
    { ...base, id: 'a', phone: '02 9123 4567' },
    { ...base, id: 'b', email: 'b@example.org' },
    { ...base, id: 'c', phone: '02 9789 1234' },
    { ...base, id: 'd', email: 'd@example.org' },
    { ...base, id: 'e', phone: '+61 2 9123 4567' },
    { ...base, id: 'f', email: 'B@example.org' },
    { ...base, id: 'g' },
  ]
  const discover = vi.fn(async () => ({
    rows,
    ids: rows.map((r) => r.id),
    reviews: [],
    failed: [],
    cursor: 4,
    checked: base.checked,
    scope: 'Sydney',
  }))
  try {
    leadRoutes(server, undefined, discover)
    const run = await server.inject({
      method: 'POST',
      url: '/api/website-sales/batch',
      payload: {},
    })
    expect(run.statusCode).toBe(200)
    expect(discover).toHaveBeenCalledWith(0, new Set(), undefined, 'either')
    expect(run.json().criteria.contact).toBe('Email or phone')
    expect(run.json().rows.map((r: { id: string }) => r.id)).toEqual(['a', 'b', 'c', 'd'])
    const headers = { cookie: String(run.headers['set-cookie']).split(';')[0] }
    expect(
      (
        await server.inject({
          method: 'POST',
          url: '/api/website-sales/batch',
          headers,
          payload: {},
        })
      ).json().rows,
    ).toEqual([])
    expect(
      (await server.inject({ method: 'GET', url: '/api/leads', headers })).json(),
    ).toHaveLength(4)
  } finally {
    await server.close()
    vi.unstubAllEnvs()
  }
})
