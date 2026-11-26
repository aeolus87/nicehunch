import { it, expect, vi } from 'vitest'
import { internetSearch } from './internet.js'
import { leadershipBrief, lookupLeadership } from './leadership.js'
import { supportedFindings } from './research-agent.js'

it('keeps public search pages separate from leads and reports partial sources', async () => {
  vi.stubEnv('NICEHUNCH_RESEARCH_MODEL', '')
  try {
    const hit = {
      title: 'Sponsor directory',
      url: 'https://example.org/sponsors',
      description: 'Published sources',
    }
    const r = await internetSearch(
      'Ottawa sponsorship partners',
      async () => [hit, hit, { ...hit, url: 'javascript:alert(1)' }],
      async () => {
        throw Error()
      },
    )
    expect(r.sources).toEqual([hit])
    expect(r.rows).toEqual([])
    expect(r.warnings).toEqual(['News unavailable.'])
  } finally {
    vi.unstubAllEnvs()
  }
})
it('resolves named roles and rejects expired statements and organization-valued claims', async () => {
  const plan = leadershipBrief('Who is the CEO of Example?')!
  expect(plan.company).toBe('Example')
  expect(leadershipBrief('Find CEO of Example with a public email')).toBeUndefined()
  const claim = (id: string) => ({ mainsnak: { datavalue: { value: { id } } } })
  const read = vi
    .fn()
    .mockResolvedValueOnce({ search: [{ label: 'Example', id: 'Q1' }] })
    .mockResolvedValueOnce({
      entities: {
        Q1: {
          claims: {
            P169: [claim('Q2'), { ...claim('Q3'), qualifiers: { P582: [{}] } }, claim('Q4')],
          },
        },
      },
    })
    .mockResolvedValueOnce({
      entities: {
        Q2: { labels: { en: { value: 'Pat Doe' } }, claims: { P31: [claim('Q5')] } },
        Q4: { labels: { en: { value: 'Holding company' } } },
      },
    })
  expect(
    (await lookupLeadership(plan, AbortSignal.timeout(1000), read)).map((r) => r.name),
  ).toEqual(['Pat Doe'])
})
it('requires a literal supporting quote and suppresses invented identity, role or contact fields', () => {
  const docs = [
    {
      url: 'https://example.org/team',
      title: 'Team',
      description: 'Alex Lin is the Partnerships Director for Example Group.',
    },
  ]
  const lead = {
    name: 'Alex Lin',
    role: 'Partnerships Director',
    quote: docs[0].description,
    source: 0,
    email: 'madeup@example.org',
  }
  expect(
    supportedFindings(
      {
        leads: [
          lead,
          lead,
          { ...lead, name: 'Other Person' },
          { ...lead, role: 'Founder' },
          { ...lead, source: -1 },
        ],
      },
      docs,
    ),
  ).toMatchObject([{ name: 'Alex Lin', email: undefined }])
})

import { placeBrief, searchPlaces } from './world-places.js'
it('applies city, category, contact rule and target without silently dropping niche requirements', async () => {
  const plan = placeBrief('Find 2 pharmacies in Vienna, Austria with phone or email')!
  expect(plan).toMatchObject({ limit: 2, city: 'Vienna, Austria', contact: 'either' })
  expect(placeBrief('Find independent pharmacies in Vienna')).toBeUndefined()
  const read = vi.fn().mockResolvedValue([
    { id: 1, type: 'node', tags: { name: 'A', amenity: 'pharmacy', email: 'one@example.org' } },
    { id: 2, type: 'node', tags: { name: 'B', amenity: 'pharmacy', phone: '0123456789' } },
    { id: 3, type: 'node', tags: { name: 'X', amenity: 'bar', phone: '0123000000' } },
  ])
  const result = await searchPlaces(
    plan,
    AbortSignal.timeout(1000),
    async () => ({ relation: '1', center: undefined }),
    read,
    async () => {
      throw Error('City map service unavailable')
    },
  )
  expect(result.rows.map((row) => row.name)).toEqual(['A', 'B'])
})
it('reads separate published contact values within a city boundary before applying AND', async () => {
  const plan = placeBrief('Find 2 opticians in Rome, Italy with a public phone and email')!
  const result = await searchPlaces(
    plan,
    AbortSignal.timeout(1000),
    async () => ({ relation: '41485' }),
    async () => {
      throw Error('Unexpected fallback')
    },
    async () => [
      {
        type: 'node',
        id: 5,
        tags: {
          name: 'Shop A',
          shop: 'optician',
          phone: '+39 06 1234567;+39 06 9876543',
          email: 'bad;hello@example.it',
        },
      },
      {
        type: 'node',
        id: 6,
        tags: { name: 'Shop B', shop: 'optician', phone: '(   ) -', email: 'hello@example.org' },
      },
    ],
  )
  expect(result.partial).toBe(false)
  expect(result.rows.map((r) => [r.name, r.phone, r.email])).toEqual([
    ['Shop A', '+39 06 1234567', 'hello@example.it'],
  ])
})
it('counts only locally addressed records when falling back to a city-centre map tile', async () => {
  const read = vi
    .fn()
    .mockRejectedValueOnce(Error('Unavailable'))
    .mockResolvedValueOnce([
      { id: 1, type: 'node', tags: { name: 'Unknown location', amenity: 'cafe' } },
      {
        id: 2,
        type: 'node',
        tags: { name: 'City café', amenity: 'cafe', 'addr:city': 'Helsinki' },
      },
    ])
  const result = await searchPlaces(
    placeBrief('Cafés in Helsinki')!,
    AbortSignal.timeout(1000),
    async () => ({ relation: '1', center: { lon: 24, lat: 60 } }),
    read,
    async () => {
      throw Error('City map service unavailable')
    },
  )
  expect(result.partial).toBe(true)
  expect(result.rows.map((r) => r.name)).toEqual(['City café'])
})

import { professionalRole, publishedRoleMatches } from './professional-role.js'
it('matches the role and employer on the same publisher profile including graph references', () => {
  const plan = professionalRole(
    'Find Partnerships Director at Example Group with a public work email',
  )!
  const employer = { '@id': '#org', '@type': 'Organization', name: 'Example Group' }
  const person = {
    '@type': 'Person',
    name: 'Sam Lee',
    email: 'mailto:sam.lee@example.org',
    jobTitle: 'Partnerships Director',
    worksFor: { '@id': '#org' },
  }
  const other = { ...person, name: 'Other Person', worksFor: { name: 'Other Group' } }
  const wrongRole = { ...person, name: 'Another Person', jobTitle: 'Partnerships Assistant' }
  expect(
    publishedRoleMatches(
      plan,
      [{ '@graph': [person, employer, other, wrongRole] }],
      new URL('https://example.org/team'),
    ).map((r) => [r.name, r.email]),
  ).toEqual([['Sam Lee', 'sam.lee@example.org']])
})

it('preserves either contact when a brief asks for a business email or telephone number', async () => {
  const brief =
    'Find 2 cafés in Helsinki with a publicly listed business email or a telephone number'
  expect(placeBrief(brief)?.contact).toBe('either')
  const row = {
    id: '1',
    name: 'Test Café',
    market: 'Helsinki',
    address: '',
    kind: 'Café',
    source: 'https://example.org',
    checked: '',
    signal: '',
    phone: '12345678',
  }
  for (const request of [brief, 'Could you please ' + brief + '?']) {
    const result = await internetSearch(
      request,
      async () => [],
      async () => [],
      undefined,
      async () => ({ rows: [row], inspected: 1, partial: false }),
    )
    expect(result.rows).toEqual([row])
  }
})

it('tries the second search provider after a successful empty response', async () => {
  const { searchWeb } = await import('./internet.js')
  const hit = { title: 'Bristol sponsors', url: 'https://example.org', description: '' }
  expect(
    await searchWeb(
      'Bristol sponsors',
      AbortSignal.timeout(1000),
      async () => [],
      async () => [hit],
    ),
  ).toEqual([hit])
})

it('qualifies GitHub organizations by their own public profile, location and requested contact', async () => {
  const { githubBrief, githubOrganizations } = await import('./github-organizations.js')
  const plan = githubBrief('Find 2 GitHub organizations in Berlin with a public email')!
  expect(githubBrief('Find GitHub organizations in Berlin with funding')).toBeUndefined()
  const profiles = ['first', 'other', 'empty'].map((login, i) => ({
    type: 'Organization',
    id: i + 1,
    login,
    email: i < 2 ? 'contact@example.org' : null,
    location: i === 1 ? 'New Berlin' : 'Berlin, Germany',
  }))
  const result = await githubOrganizations(plan, AbortSignal.timeout(1000), async (url) =>
    url.pathname.startsWith('/search')
      ? { items: profiles }
      : profiles.find((p) => url.pathname.endsWith('/' + p.login)),
  )
  expect(result.rows.map((r) => r.name)).toEqual(['first'])
  expect(result.screened).toBe(3)
})

it('keeps catalog businesses with their own sites out of social-website searches', async () => {
  vi.stubEnv('BRIEFAVANE_DB', ':memory:')
  const { default: fastify } = await import('fastify')
  const { leadRoutes } = await import('../leads/lead.routes.js')
  const app = fastify()
  try {
    leadRoutes(app)
    const result = (
      await app.inject({
        method: 'POST',
        url: '/api/search',
        payload: {
          prompt:
            'Find Sydney dental clinics using a Facebook or Instagram profile as their listed website with public phone or email',
        },
      })
    ).json()
    expect(result.mode).toBe('website-sales')
    expect(result.rows.map((r: { name: string }) => r.name)).toEqual([
      'Dr Veytsblit Dental Surgery',
    ])
  } finally {
    await app.close()
    vi.unstubAllEnvs()
  }
})

it('links independent organization and person sources and rejects a different employer', async () => {
  const { findOrganizationContacts } = await import('./research-agent.js')
  const sponsor = 'Ottawa-based ABC Group sponsored the 2026 mental-health gala.'
  const person = 'Ava Ross is Partnerships Director at ABC Group.'
  const org = { title: 'Gala', url: 'https://example.org/gala', description: sponsor }
  for (const quote of [person, person.replace('Group', 'Groupware')]) {
    const profile = { title: 'Team', url: 'https://example.net/team', description: quote }
    const infer = vi
      .fn()
      .mockResolvedValueOnce({
        organizations: [{ organization: 'ABC Group', quote: sponsor, source: 0 }],
        roleQuery: 'partnerships',
      })
      .mockResolvedValueOnce({
        leads: [{ name: 'Ava Ross', role: 'Partnerships Director', quote, source: 0 }],
      })
    const result = await findOrganizationContacts(
      'Find a sponsor and contact',
      [org],
      async () => [profile],
      AbortSignal.timeout(3000),
      infer,
    )
    if (quote === person)
      expect(result).toMatchObject([
        { name: 'Ava Ross', source: profile.url, organizationSource: org.url },
      ])
    else expect(result).toEqual([])
  }
})

it('attaches the named employee’s own email and exact role from the same staff card', async () => {
  const { publisherReader } = await import('./contact.js')
  const { searchStaff } = await import('./staff-directory.js')
  const html =
    '<article><h4><a href="mailto:wrong@example.org">Sam Dane</a></h4><p>Former Director of Partnerships</p></article><article><h4><a href="mailto:correct@example.org">Ava Rose</a></h4><p>Director of Partnerships</p></article>'
  const result = await searchStaff(
    { role: 'Director of Partnerships', address: 'https://example.org/team' },
    AbortSignal.timeout(3000),
    (site, signal) =>
      publisherReader(site, signal, async (url) => ({
        status: url.pathname === '/robots.txt' ? 404 : 200,
        type: 'text/html',
        body: html,
      })),
  )
  expect(result.rows.map((r) => [r.name, r.email])).toEqual([['Ava Rose', 'correct@example.org']])
})

it('requires the same named practice, postcode and contact identity on NSW directory pages', async () => {
  const { practiceBrief, searchPractices } = await import('./practice-search.js')
  const plan = practiceBrief(
    'Find 10 unique dental clinics in Hurstville NSW 2220 with a public email or phone',
  )!
  expect(plan).toMatchObject({ suburb: 'hurstville', postcode: '2220', contact: 'either' })
  expect(
    practiceBrief('Find dentists in Hurstville NSW 2220 with a phone that offer implants'),
  ).toBeUndefined()
  const cases = ['one', 'duplicate', 'advert', 'wrong-postcode', 'wrong-heading']
  const listings = cases.map((id) => ({
    name: 'Practice ' + id,
    href: 'https://www.dentist.com.au/dentist-detail/' + id,
  }))
  const found = await searchPractices(
    plan,
    AbortSignal.timeout(3000),
    async () => listings,
    async (url) => {
      const id = url.pathname.split('/').at(-1)
      return (
        '<h1>Practice ' +
        (id === 'wrong-heading' ? 'else' : id) +
        '</h1><div class="sec_detail"><p>1 First St</p><p>Hurstville NSW ' +
        (id === 'wrong-postcode' ? '2000' : '2220') +
        '</p></div><a data="' +
        (id === 'advert' ? 'other' : id) +
        '" href="tel:02 9123 4567">Call</a>'
      )
    },
  )
  expect(found.rows.map((r) => r.name)).toEqual(['Practice one'])
  expect(found.screened).toBe(5)
})

it('checks registered industry, headquarters and natural-person executive before accepting companies', async () => {
  const { searchCompanies, companyBrief } = await import('./company-register.js')
  const plan = companyBrief('Find 2 law firms in Lyon, France with a named executive')!
  expect(companyBrief('Find 2 law firms in Lyon, France that are hiring')).toBeUndefined()
  const c = {
    siren: '123456789',
    nom_complet: 'Example',
    etat_administratif: 'A',
    activite_principale: '69.10Z',
    nature_juridique: '5710',
    siege: { libelle_commune: 'Lyon' },
    dirigeants: [
      {
        type_dirigeant: 'personne physique',
        nom: 'Example',
        prenoms: 'Alice',
        qualite: 'Président de SAS',
      },
    ],
  }
  const found = await searchCompanies(
    plan,
    AbortSignal.timeout(1000),
    async (url) => {
      expect(url.searchParams.get('code_postal')).toBe('69001')
      return {
        total_pages: 1,
        results: [
          { ...c, siege: { libelle_commune: 'Lille' } },
          { ...c, etat_administratif: 'C' },
          { ...c, dirigeants: [{ ...c.dirigeants[0], qualite: 'Commissaire aux comptes' }] },
          c,
          c,
        ],
      }
    },
    async () => ['69001'],
  )
  expect(found.rows.map((r) => r.officer)).toEqual([
    { name: 'Alice Example', role: 'Président de SAS' },
  ])
})

it('accepts an explicitly requested alternative staff role without requiring an unrequested email', async () => {
  const { searchStaff } = await import('./staff-directory.js')
  const { publisherReader } = await import('./contact.js')
  const html = '<article><h3>Alex Example</h3><p>Head of Growth</p></article>'
  const result = await searchStaff(
    { role: 'VP of Marketing or Head of Growth', address: 'https://example.org/team' },
    AbortSignal.timeout(1500),
    (u, s) =>
      publisherReader(u, s, async (url) => ({
        status: url.pathname === '/robots.txt' ? 404 : 200,
        type: 'text/html',
        body: html,
      })),
  )
  expect(result.rows).toMatchObject([
    { name: 'Alex Example', kind: 'Head of Growth', email: undefined },
  ])
})

it('checks exact employer domains on external charts and honors explicit source and contact restrictions', async () => {
  const { staffBrief, searchStaff } = await import('./staff-directory.js')
  const { publisherReader } = await import('./contact.js')
  const person = { '@type': 'Person', name: 'Alex Doe', jobTitle: 'Vice President of Marketing' }
  const entry = (url: string, name: string) => ({
    '@type': 'Organization',
    url,
    employee: [{ ...person, name }],
  })
  const read = (site: URL, signal: AbortSignal) =>
    publisherReader(site, signal, async (url) => ({
      status: url.pathname === '/robots.txt' ? 404 : 200,
      type: 'text/html',
      body:
        site.hostname === 'theorg.com'
          ? [
              entry('https://example.io', 'Wrong Employer'),
              entry('https://www.example.org', 'Alex Doe'),
            ]
              .map((o) => '<script type="application/ld+json">' + JSON.stringify(o) + '</script>')
              .join('')
          : '<h1>Example</h1>',
    }))
  for (const [prompt, names] of [
    ['Who is the VP of Marketing at example.org?', ['Alex Doe']],
    ['Find the VP of Marketing at example.org with a published email', []],
    ['Find the VP of Marketing on https://example.org', []],
  ] as const) {
    const r = await searchStaff(staffBrief(prompt)!, AbortSignal.timeout(1500), read)
    expect(r.rows.map((p) => p.name)).toEqual(names)
  }
})

it('maps active founders to the requested executive role at the exact employer domain', async () => {
  const { founderRows } = await import('./staff-directory.js')
  const source = new URL('https://www.ycombinator.com/companies/acme')
  const org = {
    slug: 'acme',
    name: 'Acme',
    website: 'https://www.acme.example',
    founders: [
      { full_name: 'Ana Cruz', title: 'Co-founder & CTO', is_active: true },
      { full_name: 'Bea Gray', title: 'Chief Executive Officer', is_active: false },
      { full_name: 'Sam Hall', title: null, is_active: true },
    ],
  }
  const html = "<div data-page='" + JSON.stringify({ props: { company: org } }) + "'></div>"
  expect(founderRows(html, source, 'acme.example', new Set(['cto'])).map((r) => r.name)).toEqual([
    'Ana Cruz',
  ])
  expect(
    founderRows(html, source, 'acme.example', new Set(['founder'])).map((r) => r.name),
  ).toEqual(['Ana Cruz', 'Sam Hall'])
  expect(founderRows(html, source, 'other.example', new Set(['ceo']))).toEqual([])
})

it('recognizes labeled leadership cards, keeps published seniority and excludes testimonials and other departments', async () => {
  const { publisherReader } = await import('./contact.js')
  const { searchStaff } = await import('./staff-directory.js')
  const card = (cls: string, name: string, role: string) =>
    '<div class="' +
    cls +
    '"><div class="leadership-name">' +
    name +
    '</div><div class="leadership-title">' +
    role +
    '</div></div>'
  const read: typeof publisherReader = (url, signal) =>
    publisherReader(url, signal, async (target) => ({
      status: 200,
      type: target.pathname === '/robots.txt' ? 'text/plain' : 'text/html',
      body:
        target.pathname === '/robots.txt'
          ? ''
          : card('leadership-bio', 'Jane Hill', 'Senior Vice President of Marketing') +
            card('leadership-bio', 'Chris Jones', 'SVP of Product Marketing') +
            card('testimonial-card', 'Sam Lee', 'VP of Marketing'),
    }))
  const result = await searchStaff(
    { role: 'VP of Marketing', address: 'https://acme.example/company', allowChart: false },
    AbortSignal.timeout(1000),
    read,
  )
  expect(result.rows.map((r) => [r.name, r.kind])).toEqual([
    ['Jane Hill', 'Senior Vice President of Marketing'],
  ])
  expect(
    (
      await searchStaff(
        { role: 'VP of Marketing', address: 'https://acme.example/company', requireEmail: true },
        AbortSignal.timeout(1000),
        read,
      )
    ).rows,
  ).toHaveLength(0)
})

it('continues an email-required search past a matching name and associates only a published individual mailbox', async () => {
  const { publisherReader } = await import('./contact.js')
  const { searchStaff } = await import('./staff-directory.js')
  const card = (name: string, contact: string) =>
    '<div class="team-card"><div class="team-name">' +
    name +
    '</div><div class="team-role">Head of Marketing</div><span>' +
    contact +
    '</span></div>'
  const read: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => ({
      status: 200,
      type: url.pathname === '/robots.txt' ? 'text/plain' : 'text/html',
      body:
        url.pathname === '/robots.txt'
          ? ''
          : url.pathname === '/'
            ? card('Bea Jones', '') + '<a href="/team">Our team</a>'
            : card(
                'Bea Jones',
                'Team contact: info@example.org or bea.jones@example.org <a href="https://linkedin.com/in/bea-jones?ref=team">LinkedIn</a>',
              ) + card('Evan Stone', 'info@example.org'),
    }))
  const result = await searchStaff(
    { address: 'https://example.org', role: 'Head of Marketing', requireEmail: true },
    AbortSignal.timeout(1000),
    read,
  )
  expect(result.rows[0]?.professionalProfile).toEqual({
    employerDomain: 'example.org',
    url: 'https://www.linkedin.com/in/bea-jones/',
  })
  expect(result.rows.map((row) => [row.name, row.email, row.source])).toEqual([
    ['Bea Jones', 'bea.jones@example.org', 'https://example.org/team'],
  ])
})

it('attributes table emails to their own staff row across reordered and unlabelled directories', async () => {
  const { publisherReader } = await import('./contact.js')
  const { searchStaff } = await import('./staff-directory.js')
  const html =
    '<table><tr><th>Role</th><th>Name</th></tr><tr><td>Director</td><td><a href="mailto:ana.cruz@example.org">Ana Cruz</a></td></tr></table>' +
    '<table id="staff-directory"><tr><td>Alex Chen</td><td>Director</td><td>alex.chen@example.org</td></tr><tr><td>Rae Dean</td><td>Director</td><td>alex.chen@example.org</td></tr></table>' +
    '<table id="sponsors"><tr><td>Kai Reed</td><td>Director</td><td>kai.reed@example.org</td></tr></table>'
  const read: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => ({
      status: 200,
      type: url.pathname === '/robots.txt' ? 'text/plain' : 'text/html',
      body: url.pathname === '/robots.txt' ? '' : html,
    }))
  const result = await searchStaff(
    { address: 'https://example.org/staff', role: 'Director', requireEmail: true },
    AbortSignal.timeout(1000),
    read,
  )
  expect(result.rows.map((row) => row.email)).toEqual([
    'ana.cruz@example.org',
    'alex.chen@example.org',
  ])
})

it('recovers an indexed staff directory and rejects namesakes, search snippets and job ads', async () => {
  const { publisherReader } = await import('./contact.js')
  const pages: string[] = []
  const read: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => {
      pages.push(url.href)
      const card =
        '<div class="team-card"><span class="team-name">Bea Stone</span><span class="team-role">Head of Marketing</span><span>bea.stone@acme.example</span></div>'
      return {
        status: 200,
        type: url.pathname === '/robots.txt' ? 'text/plain' : 'text/html',
        body: url.pathname === '/people/leadership' ? card : '',
      }
    })
  const hits = [
    'https://other.example/people/leadership',
    'https://acme.example/jobs/team/head-of-marketing',
    'https://acme.example/people/leadership',
  ].map((url) => ({ title: 'Found a person', description: 'Unverified search text', url }))
  let automaticQueries = 0
  const automatic = await internetSearch(
    'Find the Head of Marketing at https://acme.example with a public email',
    async () => {
      automaticQueries++
      return hits
    },
    undefined,
    undefined,
    undefined,
    read,
  )
  expect(automatic.rows).toHaveLength(0)
  expect(automaticQueries).toBe(0)
  const result = await internetSearch(
    'Find the Head of Marketing at https://acme.example with a public email',
    async () => hits,
    undefined,
    undefined,
    undefined,
    read,
    true,
  )
  expect(result.rows.map((x) => [x.name, x.email])).toEqual([
    ['Bea Stone', 'bea.stone@acme.example'],
  ])
  expect(result.sources?.map((s) => s.url)).toEqual(['https://acme.example/people/leadership'])
  expect(pages.some((url) => url.includes('other.example') || url.includes('/jobs/'))).toBe(false)
})

it('matches the visible role to the same named portrait even with a bio button before the heading', async () => {
  const { publisherReader } = await import('./contact.js')
  const url = new URL('https://example.org/team')
  const card = (alt: string, name: string) =>
    '<div><div><img alt="' +
    alt +
    '"><span>View bio</span></div><h3>' +
    name +
    '</h3><p>Chief Growth Officer</p></div>'
  const get = publisherReader(url, AbortSignal.timeout(1000), async (u) => ({
    status: 200,
    type: u.pathname === '/robots.txt' ? 'text/plain' : 'text/html',
    body:
      u.pathname === '/robots.txt'
        ? ''
        : card('Alex Chen, Chief Growth Officer', 'Alex Chen') +
          card('Other Person, Chief Growth Officer', 'Emma Rose'),
  }))
  expect((await get(url)).staff).toEqual([{ name: 'Alex Chen', role: 'Chief Growth Officer' }])
})

it('takes research-chart roles only from the subject employer and its current leadership or org chart', async () => {
  const { publisherReader } = await import('./contact.js')
  const { researchChart } = await import('./staff-directory.js')
  const source = new URL('https://acme.example')
  const card = (name: string, title: string, id: string) =>
    '<a class="pcard" href="https://www.linkedin.com/in/' +
    id +
    '"><div class="pcard-name">' +
    name +
    '</div><div class="pcard-title">' +
    title +
    '</div></a>'
  const html = (host: string) =>
    '<script type="application/ld+json">' +
    JSON.stringify({ '@graph': [{ '@type': 'Organization', url: 'https://' + host }] }) +
    '</script><section id="leadership">' +
    card('Jules Lee', 'VP Marketing', 'jules-lee') +
    card('Alex C', 'VP Sales', 'alex') +
    '</section><section id="talent">' +
    card('Former Person', 'VP Marketing', 'former') +
    '</section>'
  const read: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (u) => ({
      status: 200,
      type: u.pathname === '/robots.txt' ? 'text/plain' : 'text/html',
      body:
        u.pathname === '/robots.txt'
          ? ''
          : html(u.pathname.endsWith('acme-inc') ? 'acme.example' : 'namesake.example'),
    }))
  const rows = await researchChart(
    source,
    'Vice President of Marketing',
    AbortSignal.timeout(1000),
    read,
    'acme-inc',
  )
  expect(rows[0]?.professionalProfile).toEqual({
    employerDomain: 'acme.example',
    url: 'https://www.linkedin.com/in/jules-lee',
  })
  expect(rows.map((row) => [row.name, row.kind, row.source])).toEqual([
    ['Jules Lee', 'VP Marketing', 'https://research.crustdata.com/company/acme-inc'],
  ])
  expect(
    await researchChart(source, 'Vice President of Marketing', AbortSignal.timeout(1000), read),
  ).toEqual([])
})

import { overturePlace } from './overture-places.js'
it('checks the listed locality, business category, contact rule and operating status on Overture places', () => {
  const plan = placeBrief('Find 10 bakeries in Bristol, England with public email and phone')!
  const record = {
    id: '12345678-1234-1234-1234-123456789abc',
    '@name': 'Saturday Bakery',
    confidence: 0.88,
    basic_category: 'bakery',
    operating_status: 'open',
    addresses: JSON.stringify([{ locality: 'Bristol', freeform: '1 Market Street' }]),
    phones: '["+441171234567"]',
    emails: '["hello@example.org"]',
  }
  expect(overturePlace(record, plan, 'test')).toMatchObject({
    name: 'Saturday Bakery',
    phone: '+441171234567',
  })
  for (const changes of [
    { phones: '[]' },
    { emails: '[]' },
    { operating_status: 'permanently_closed' },
    { basic_category: 'supermarket' },
    { addresses: '[{"locality":"Bath"}]' },
    { confidence: 0.4 },
  ]) {
    expect(overturePlace({ ...record, ...changes }, plan, 'test')).toBeUndefined()
  }
  expect(
    overturePlace({ ...record, emails: '[]' }, { ...plan, contact: 'either' }, 'test')?.phone,
  ).toBeTruthy()
})

it('recovers a missing or stale email only on a matching business site and keeps both sources', async () => {
  const { confirmPlaceEmails } = await import('./world-places.js')
  const { businessContact } = await import('./business-contact.js')
  const plan = placeBrief(
    'Find 3 bakeries in Bristol, England with an email on their website and phone',
  )!
  expect(plan).toMatchObject({ siteEmail: true, contact: 'both' })
  const base = {
    id: '1',
    name: 'North Bakery',
    phone: '+441171234567',
    kind: 'Bakery',
    market: 'Bristol',
    address: '',
    signal: '',
    checked: '',
    source: 'https://directory.example/1',
    businessWebsite: 'https://bakery.example',
    email: 'obsolete@bakery.example',
  }
  const reader = () => async (url: URL) => ({
    url,
    text:
      url.hostname === 'bakery.example'
        ? 'North Bakery, Bristol. hello[@]bakery.example'
        : 'Unrelated shop. owner@other.example',
    links: [],
    staff: [],
    metadata: [],
    implantLinks: [],
  })
  const result = await confirmPlaceEmails(
    [
      base,
      { ...base, id: '2', businessWebsite: 'https://other.example' },
      { ...base, id: '3', phone: undefined },
      { ...base, id: '4', businessWebsite: 'https://facebook.com/shop' },
    ],
    plan,
    AbortSignal.timeout(500),
    (site, rule, sig, _reader, offering, identity) =>
      businessContact(site, rule, sig, reader, offering, identity),
    async () => 'mx',
  )
  expect(result.rows).toHaveLength(1)
  expect(result.checks).toMatchObject({ attempted: 3, published: 1, noMatchingEmail: 2 })
  expect(result.rows[0]).toMatchObject({
    id: '1',
    email: 'hello@bakery.example',
    directory: base.source,
    source: 'https://bakery.example/',
  })
})

it('accepts a business-branded webmail link on a matched site and ignores unrelated addresses', async () => {
  const { businessContact } = await import('./business-contact.js')
  const reader = () => async (url: URL) => ({
    url,
    text: '',
    staff: [],
    metadata: [],
    implantLinks: [],
    links: ['mailto:designer@gmail.com', 'mailto:sweetcrumbbakery@gmail.com'],
  })
  const check = (identity: boolean) =>
    businessContact(
      'sweetcrumb.example',
      'email',
      AbortSignal.timeout(100),
      reader,
      undefined,
      () => identity,
      'Sweet Crumb Bakery',
    )
  expect((await check(true))?.email).toBe('sweetcrumbbakery@gmail.com')
  expect(await check(false)).toBeUndefined()
})

it('distinguishes a mail exchanger, implicit host, explicit no-mail domain and DNS failure', async () => {
  const { mailRouting } = await import('./mail-routing.js')
  const resolver = { resolveMx: vi.fn(), resolve4: vi.fn(), resolve6: vi.fn(), cancel: vi.fn() }
  const check = () => mailRouting('example.org', AbortSignal.timeout(200), resolver)
  resolver.resolveMx.mockResolvedValueOnce([{ priority: 10, exchange: 'mx.example.org' }])
  expect(await check()).toBe('mx')
  resolver.resolveMx.mockResolvedValueOnce([{ priority: 0, exchange: '' }])
  expect(await check()).toBe('unavailable')
  resolver.resolveMx.mockRejectedValueOnce({ code: 'ENODATA' })
  resolver.resolve4.mockResolvedValueOnce(['192.0.2.2'])
  resolver.resolve6.mockRejectedValueOnce({ code: 'ENODATA' })
  expect(await check()).toBe('implicit')
  resolver.resolveMx.mockRejectedValueOnce({ code: 'ETIMEOUT' })
  expect(await check()).toBe('unknown')
})

it('rejects a directory bookshop whose own homepage currently sells travel', async () => {
  const { confirmPlaceEmails } = await import('./world-places.js')
  const { businessContact } = await import('./business-contact.js')
  const row = {
    id: 'store',
    kind: 'Bookshop',
    source: 'https://directory.example/store',
    name: 'Reise Haus',
    market: 'Leipzig, Germany',
    address: '',
    signal: '',
    checked: '',
    businessWebsite: 'https://reise.example',
  }
  const plan = placeBrief('Find bookshops in Leipzig, Germany with a website-confirmed email')!
  const reader = () => async (url: URL) => ({
    url,
    text: 'Reise Haus Leipzig. Reisebüro. Hier Ihre Reise buchen.',
    links: ['mailto:info@reise.example'],
    staff: [],
    metadata: [],
    implantLinks: [],
  })
  const result = await confirmPlaceEmails(
    [row],
    plan,
    AbortSignal.timeout(100),
    (site, rule, signal, _reader, offering, identity) =>
      businessContact(site, rule, signal, reader, offering, identity),
  )
  expect(result.rows).toEqual([])
  expect(result.checks.noMatchingEmail).toBe(1)
})

it('ties structured contact points to the exact local business before accepting them', async () => {
  const { businessContact } = await import('./business-contact.js')
  const bakery = {
    '@type': 'Bakery',
    name: 'North Bakery',
    address: { addressLocality: 'Bristol' },
  }
  const reader = () => async (url: URL) => ({
    url,
    text: 'Fresh bread from our bakery',
    links: [],
    staff: [],
    implantLinks: [],
    metadata: [
      {
        '@graph': [
          { ...bakery, url: 'https://other.example', email: 'wrong@bakery.example' },
          { ...bakery, name: 'Other Bakery', email: 'unrelated@bakery.example' },
          {
            ...bakery,
            contactPoint: [
              { contactType: 'security', email: 'alerts@bakery.example' },
              { contactType: 'sales', email: 'orders@bakery.example' },
            ],
          },
        ],
      },
    ],
  })
  const found = await businessContact(
    'bakery.example',
    'email',
    AbortSignal.timeout(200),
    reader,
    /bakery/i,
    (text) => text.includes('North Bakery Bristol'),
  )
  expect(found?.email).toBe('orders@bakery.example')
})

it('keeps checking ranked sites while a previous website is still loading', async () => {
  const { confirmPlaceEmails } = await import('./world-places.js')
  const plan = placeBrief('Find 2 cafes in Lyon with a website-confirmed email')!
  const rows = Array.from({ length: 8 }, (_, i) => ({
    id: String(i),
    name: 'Cafe ' + i,
    source: 'https://directory.example/' + i,
    kind: 'Café',
    market: 'Lyon',
    address: '',
    checked: '',
    signal: '',
    businessWebsite: 'https://c' + i + '.example/',
  }))
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  let active = 0,
    peak = 0
  const started: string[] = []
  const work = confirmPlaceEmails(
    rows,
    plan,
    AbortSignal.timeout(2000),
    async (site) => {
      started.push(site)
      active++
      peak = Math.max(peak, active)
      if (site.includes('c0.')) await pending
      active--
      if (!/c[045]\./.test(site)) return
      return { source: site, email: 'hello@' + new URL(site).hostname, phone: undefined }
    },
    async () => 'mx',
  )
  try {
    await vi.waitFor(() => expect(started).toContain('https://c5.example/'), { timeout: 500 })
  } finally {
    release()
  }
  const results = await work
  expect(peak).toBeLessThanOrEqual(4)
  expect(results.rows.map((r) => r.id)).toEqual(['0', '4'])
})

it('keeps social accounts that the matched business identifies and drops unrelated publisher links', async () => {
  const { businessContact } = await import('./business-contact.js')
  const reader = () => async (url: URL) => ({
    url,
    text: 'North Bakery Bristol. Artisan bakery.',
    links: [
      'mailto:orders@northbakery.example',
      'https://instagram.com/northbakery',
      'https://linkedin.com/company/other-company',
    ],
    identityLinks: ['https://facebook.com/northbakesbristol'],
    staff: [],
    implantLinks: [],
    metadata: [
      {
        '@type': 'Bakery',
        name: 'North Bakery',
        address: { addressLocality: 'Bristol' },
        sameAs: ['https://linkedin.com/company/northbakeryltd', 'https://facebook.com/sharer.php'],
      },
    ],
  })
  const found = await businessContact(
    'northbakery.example',
    'email',
    AbortSignal.timeout(100),
    reader,
    /bakery/i,
    (text) => text.includes('North Bakery Bristol'),
    'North Bakery',
  )
  expect(found?.socials?.map((s) => [s.platform, s.url, s.source])).toEqual([
    ['Instagram', 'https://www.instagram.com/northbakery/', 'https://northbakery.example/'],
    ['Facebook', 'https://www.facebook.com/northbakesbristol/', 'https://northbakery.example/'],
    [
      'LinkedIn',
      'https://www.linkedin.com/company/northbakeryltd/',
      'https://northbakery.example/',
    ],
  ])
})

it('finds a requested business profile without requiring an email, retaining any explicit contact rule', async () => {
  const { confirmPlaceEmails } = await import('./world-places.js')
  const { businessContact } = await import('./business-contact.js')
  const plan = placeBrief('Find 3 cafes in Lyon, France with Instagram profiles')!
  expect(plan).toMatchObject({ platform: 'Instagram', siteEmail: false, limit: 3 })
  expect(plan.contact).toBeUndefined()
  expect(placeBrief('Find 3 cafes in Lyon, France with a phone and Instagram')?.contact).toBe(
    'phone',
  )
  const row = {
    id: 'a',
    name: 'Coffee Place',
    source: 'https://directory.example/a',
    market: 'Lyon',
    kind: 'Café',
    address: '',
    checked: '',
    signal: '',
    businessWebsite: 'https://coffee.example',
    directoryProfileHints: [
      'https://www.instagram.com/cornercoffee/',
      'https://www.instagram.com/neverlinked/',
    ],
  }
  const reader = () => async (url: URL) => ({
    url,
    text: 'Coffee Place Lyon. Coffee and espresso.',
    links: ['https://instagram.com/cornercoffee', 'https://www.facebook.com/coffeeplace/'],
    metadata: [],
    staff: [],
    implantLinks: [],
  })
  const lookup: typeof businessContact = (
    site,
    rule,
    signal,
    _reader,
    offer,
    identity,
    name,
    platform,
    hints,
  ) => businessContact(site, rule, signal, reader, offer, identity, name, platform, hints)
  const checked = await confirmPlaceEmails([row], plan, AbortSignal.timeout(200), lookup)
  expect(checked.rows).toHaveLength(1)
  expect(checked.rows[0].socials?.map((s) => s.url)).toEqual([
    'https://www.instagram.com/cornercoffee/',
  ])
  expect(checked.rows[0]).not.toHaveProperty('directoryProfileHints')
  expect(checked.rows[0].email).toBeUndefined()
  expect(
    (
      await confirmPlaceEmails(
        [row],
        { ...plan, contact: 'phone' },
        AbortSignal.timeout(200),
        lookup,
      )
    ).rows,
  ).toEqual([])
})

it('accepts the single Instagram account in business footer navigation and excludes sharing and author links', async () => {
  const { publisherReader } = await import('./contact.js')
  const { businessContact } = await import('./business-contact.js')
  const reader = (s: URL, signal: AbortSignal) =>
    publisherReader(s, signal, async (url) =>
      url.pathname === '/robots.txt'
        ? { status: 404, type: 'text/plain', body: '' }
        : {
            status: 200,
            type: 'text/html',
            body: `<h1>Bakery House Bristol</h1><article><footer class="social"><a href="https://www.instagram.com/writer/">author</a></footer></article><footer><div class="social-links"><a href="//www.instagram.com/breadonmain/">Instagram</a></div><div class="social-share"><a href="https://www.instagram.com/other/">Share</a></div></footer>`,
          },
    )
  const found = await businessContact(
    'bakery.example',
    'social',
    AbortSignal.timeout(300),
    reader,
    /bakery/i,
    (text) => text.includes('Bakery House Bristol'),
    'Bakery House',
    'Instagram',
  )
  expect(found?.socials?.map((p) => p.url)).toEqual(['https://www.instagram.com/breadonmain/'])
})

it('retains separate publisher pages for an email and its required social profile', async () => {
  const { businessContact } = await import('./business-contact.js')
  const reader = () => async (url: URL) => ({
    url,
    text: 'Cafe North Lyon',
    metadata: [],
    staff: [],
    implantLinks: [],
    links:
      url.pathname === '/'
        ? ['mailto:hello@north.example', '/contact']
        : ['https://instagram.com/cafenorth'],
  })
  const found = await businessContact(
    'north.example',
    'email',
    AbortSignal.timeout(100),
    reader,
    /cafe/i,
    (text) => text.includes('Cafe North Lyon'),
    'Cafe North',
    'Instagram',
  )
  expect(found?.source).toBe('https://north.example/')
  expect(found?.socials?.[0].source).toBe('https://north.example/contact')
})

it('discovers businesses directly on Bluesky and preserves contact, city and identity requirements', async () => {
  const { blueskyBrief, searchBluesky } = await import('./bluesky.js')
  const plan = blueskyBrief('Find 3 bookshops in London on Bluesky with a public email')!
  const record = {
    did: 'did:plc:' + 'a'.repeat(24),
    handle: 'northbooks.bsky.social',
    displayName: 'North Bookshop',
    description: 'Independent bookshop in North London. orders@northbooks.example',
  }
  const input = [
    record,
    {
      ...record,
      did: 'did:plc:' + 'b'.repeat(24),
      description: 'Independent bookshop in Bristol. Shipping to London. orders@another.example',
    },
    { ...record, did: 'did:plc:' + 'c'.repeat(24), description: 'Independent bookshop in London.' },
    {
      ...record,
      did: 'did:plc:' + 'd'.repeat(24),
      description: 'I am a writer at an independent bookshop in London. hello@writer.example',
    },
  ]
  const read = vi.fn(async () => ({ actors: input, cursor: 'repeated' }))
  const found = await searchBluesky(plan, AbortSignal.timeout(500), read)
  expect(found.rows.map((r) => r.name)).toEqual(['North Bookshop'])
  expect(found.rows[0].socials?.[0].url).toBe('https://bsky.app/profile/northbooks.bsky.social')
  expect(found.screened).toBe(4)
  expect(read.mock.calls.length).toBeLessThanOrEqual(4)
  expect(blueskyBrief('Find bookshops without a website on Bluesky')).toBeUndefined()
})
it('supports a quoted topic without treating the matching account as a business', async () => {
  const { blueskyBrief, searchBluesky } = await import('./bluesky.js')
  const plan = blueskyBrief('Find 2 Bluesky profiles mentioning "urban planning"')!
  const actor = {
    did: 'did:plc:' + 'a'.repeat(24),
    handle: 'planner.bsky.social',
    displayName: 'Planner',
    description: 'I am a writer interested in urban planning',
  }
  const result = await searchBluesky(plan, AbortSignal.timeout(500), async () => ({
    actors: [actor],
  }))
  expect(result.rows[0]).toMatchObject({ kind: 'Public profile', name: 'Planner' })
})

it('preserves place and contact requirements in Portuguese local briefs', () => {
  expect(placeBrief('Encontre clientes com farmacia na regiao de sao paulo.')).toMatchObject({
    city: 'sao paulo',
    label: 'Pharmacy',
  })
  expect(placeBrief('Mostre 5 padarias em Recife com e-mail e telefone')).toMatchObject({
    city: 'Recife',
    limit: 5,
    contact: 'both',
  })
  expect(placeBrief('Busque dentistas em Porto com telefone ou email')?.contact).toBe('either')
  expect(placeBrief('Encontre farmácias em Recife que tenham dez lojas')).toBeUndefined()
})

it('reads individually attributed email from employer staff metadata and skips affiliated companies', async () => {
  const { searchStaff } = await import('./staff-directory.js')
  const { publisherReader } = await import('./contact.js')
  const person = {
    '@type': 'Person',
    name: 'Sam Lee',
    jobTitle: 'Head of Sales',
    email: 'sam.lee@example.org',
  }
  const employer = {
    '@type': 'Organization',
    url: 'https://example.org',
    employee: [person, { ...person, name: 'Taylor Gray', email: 'sales@example.org' }],
  }
  const other = {
    ...employer,
    url: 'https://other.example',
    employee: [{ ...person, name: 'Jamie Wood', email: 'jamie.wood@other.example' }],
  }
  const read: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => ({
      status: 200,
      type: url.pathname === '/robots.txt' ? 'text/plain' : 'text/html',
      body:
        url.pathname === '/robots.txt'
          ? ''
          : '<script type="application/ld+json">' +
            JSON.stringify({ '@graph': [employer, other] }) +
            '</script>',
    }))
  const result = await searchStaff(
    { address: 'https://example.org/team', role: 'Head of Sales', requireEmail: true },
    AbortSignal.timeout(1000),
    read,
  )
  expect(result.rows.map((r) => [r.name, r.email])).toEqual([['Sam Lee', 'sam.lee@example.org']])
})

it('uses the published company slug and requires the chart to identify the same employer', async () => {
  const { searchStaff } = await import('./staff-directory.js')
  const { publisherReader } = await import('./contact.js')
  const read: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => {
      const company = url.pathname === '/org/acme-labs' ? 'other.example' : 'acmelabs.example'
      const person = {
        '@type': 'Person',
        name: company === 'other.example' ? 'Wrong Person' : 'Sam Lee',
        jobTitle: 'VP Head of Marketing',
      }
      const chart = { '@type': 'Organization', url: 'https://' + company, employee: [person] }
      return {
        status: 200,
        type: url.pathname === '/robots.txt' ? 'text/plain' : 'text/html',
        body:
          url.pathname === '/robots.txt'
            ? ''
            : url.hostname === 'acmelabs.example'
              ? '<a href="https://www.linkedin.com/company/acme-labs/">Company</a>'
              : '<script type="application/ld+json">' + JSON.stringify(chart) + '</script>',
      }
    })
  const r = await searchStaff(
    { address: 'https://acmelabs.example', role: 'Head of Marketing' },
    AbortSignal.timeout(1000),
    read,
  )
  expect(r.rows.map((p) => [p.name, p.source])).toEqual([
    ['Sam Lee', 'https://theorg.com/org/acmelabs'],
  ])
})

it('adds a second publisher profile only for the same employer, name and role', async () => {
  const { publisherReader } = await import('./contact.js')
  const { searchStaff } = await import('./staff-directory.js')
  const staff =
    '<div class="team-card"><span class="team-name">Robin Hill</span><span class="team-role">VP Marketing</span></div>'
  const card = (title: string, id: string) =>
    '<a class="pcard" href="https://www.linkedin.com/in/' +
    id +
    '"><span class="pcard-name">Robin Hill</span><span class="pcard-title">' +
    title +
    '</span></a>'
  const lookup = async (cards: string) => {
    const read: typeof publisherReader = (site, signal) =>
      publisherReader(site, signal, async (url) => ({
        status: 200,
        type: url.pathname === '/robots.txt' ? 'text/plain' : 'text/html',
        body:
          url.pathname === '/robots.txt'
            ? ''
            : url.hostname === 'acme.example'
              ? staff
              : '<script type="application/ld+json">{"@graph":[{"@type":"Organization","url":"https://acme.example"}]}</script><section id="leadership">' +
                cards +
                '</section>',
      }))
    return (
      await searchStaff(
        { role: 'VP Marketing or Head of Growth', address: 'https://acme.example' },
        AbortSignal.timeout(1000),
        read,
      )
    ).rows[0]
  }
  const matched = await lookup(card('Vice President of Marketing', 'robin'))
  expect(matched.source).toBe('https://acme.example/')
  expect(matched.professionalProfile?.source).toBe('https://research.crustdata.com/company/acme')
  expect((await lookup(card('Head of Growth', 'robin'))).professionalProfile).toBeUndefined()
  expect(
    (await lookup(card('VP Marketing', 'robin') + card('VP Marketing', 'robin-2')))
      .professionalProfile,
  ).toBeUndefined()
})

it('returns distinct topic-matched Reddit post sources for an explicit post search', async () => {
  const hit = {
    title: 'Standing desks',
    description: '',
    url: 'https://www.reddit.com/r/office/comments/abcd/test/',
  }
  const news = vi.fn()
  const result = await internetSearch(
    'search reddit for posts about standing desks',
    async () => [
      hit,
      hit,
      { ...hit, url: 'https://reddit.com/r/office/' },
      { ...hit, url: 'https://example.org/r/office/comments/abcd/test/' },
      { ...hit, title: 'Other furniture', url: 'https://reddit.com/r/office/comments/xyz/other/' },
    ],
    news,
    undefined,
    undefined,
    undefined,
    false,
    async () => [],
  )
  expect(result.sources).toEqual([hit])
  expect(result.rows).toEqual([])
  expect(news).not.toHaveBeenCalled()
})

it('counts manufacturer and role matches separately from qualified individual work emails', async () => {
  const { productContactBrief, productContacts } = await import('./product-contacts.js')
  const prompt = 'find the work email of the head of marketing at a shoe brand'
  const plan = productContactBrief(prompt)!
  expect(productContactBrief(prompt + ' in Toronto')).toBeUndefined()
  const found = await productContacts(
    plan,
    AbortSignal.timeout(1000),
    async () => [{ address: 'https://shoes.example', source: 'https://www.wikidata.org/wiki/Q1' }],
    async () => ({
      mode: 'web',
      criteria: { market: '', category: '', contact: '' },
      screened: 1,
      sources: [],
      warnings: [],
      rows: ['sam.smith@shoes.example', 'sales@shoes.example', 'sam.smith@other.example'].map(
        (email) => ({
          id: email,
          email,
          kind: 'Head of Marketing',
          name: 'Sam Smith',
          address: '',
          market: '',
          signal: '',
          source: 'https://shoes.example/staff',
          checked: '',
        }),
      ),
    }),
    async () => undefined,
  )
  expect(found.rows.map((row) => row.email)).toEqual(['sam.smith@shoes.example'])
  expect(found.employerChecks.withWorkEmail).toBe(1)
  expect(found.rows[0].organizationSource).toContain('wikidata.org')
})

it('recovers a named mailbox only from a matching employer page', async () => {
  const { publishedStaffMailbox } = await import('./product-contacts.js')
  const { publisherReader } = await import('./contact.js')
  const reader: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => ({
      status: 200,
      type: 'text/html',
      body:
        url.pathname === '/robots.txt'
          ? ''
          : url.pathname === '/'
            ? '<a href="/press">Press office</a>'
            : '<p>Sam Smith, Head of Marketing</p><a href="mailto:sam.smith@shoes.example">Email Sam</a><a href="mailto:sam.smith@agency.example">Agency</a>',
    }))
  const check = (name: string) =>
    publishedStaffMailbox(name, 'https://shoes.example', AbortSignal.timeout(500), reader)
  expect(await check('Sam Smith')).toEqual({
    email: 'sam.smith@shoes.example',
    source: 'https://shoes.example/press',
  })
  expect(await check('Sally Smith')).toBeUndefined()
})

it('accepts first-name mailboxes in an identified staff row and rejects loose page mentions', async () => {
  const { publishedStaffMailbox } = await import('./product-contacts.js')
  const { publisherReader } = await import('./contact.js')
  const reader: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => ({
      status: 200,
      type: 'text/html',
      body:
        url.pathname === '/robots.txt'
          ? ''
          : `
        <p>Sam Jones and Sam Smith</p><a href="mailto:sam@brand.example">Contact</a>
        <table><tr><th>Name</th><th>Title</th><th>Email</th></tr>
        <tr><td>Sam Smith</td><td>Marketing Director</td><td>sam@brand.example</td></tr></table>`,
    }))
  const lookup = (name: string) =>
    publishedStaffMailbox(name, 'https://brand.example', AbortSignal.timeout(1000), reader)
  expect((await lookup('Sam Smith'))?.email).toBe('sam@brand.example')
  expect(await lookup('Sam Jones')).toBeUndefined()
})

it('checks the next manufacturer while an earlier employer is still loading', async () => {
  const { productContacts } = await import('./product-contacts.js')
  const domains = ['slow', 'second', 'third', 'fourth']
  const started: string[] = []
  let release!: () => void
  const slow = new Promise<void>((resolve) => {
    release = resolve
  })
  const pending = productContacts(
    { role: 'head of marketing', product: 'shoe' },
    AbortSignal.timeout(2000),
    async () =>
      domains.map((name) => ({
        address: 'https://' + name + '.example',
        source: 'https://example.org/' + name,
      })),
    async ({ address }) => {
      started.push(address)
      if (address.includes('slow')) await slow
      return {
        mode: 'web',
        criteria: { market: '', category: '', contact: '' },
        rows: [],
        sources: [],
        warnings: [],
        screened: 1,
      }
    },
  )
  try {
    await vi.waitFor(() => expect(started).toContain('https://fourth.example'), { timeout: 500 })
  } finally {
    release()
    await pending
  }
  expect(started).toHaveLength(4)
})

it('returns recent distinct topic-matched Reddit threads from the indexed community', async () => {
  const { indexedDiscussions } = await import('./reddit-discussions.js')
  const now = Date.UTC(2026, 10, 26)
  const post = {
    id: 'a123',
    subreddit: 'StandingDesk',
    title: 'First standing desk',
    created_utc: now / 1000 - 30,
  }
  const result = await indexedDiscussions(
    'standing desks',
    AbortSignal.timeout(500),
    async (path) =>
      path === 'subreddits/search'
        ? [{ display_name: 'StandingDeskEU' }, { display_name: 'StandingDesk' }]
        : [
            post,
            { ...post, id: 'b123' },
            {
              ...post,
              id: 'c123',
              title: 'Old standing desk',
              created_utc: now / 1000 - 100 * 86400,
            },
            { ...post, id: 'd123', title: 'My chair' },
            { ...post, id: 'e123', subreddit: 'Other' },
          ],
    now,
  )
  expect(result.map((s) => s.url)).toEqual(['https://www.reddit.com/r/StandingDesk/comments/a123/'])
})

it('distinguishes shopping questions from ownership, selling and maintenance posts', async () => {
  const { buyingRequest } = await import('./reddit-discussions.js')
  const match = (title: string) => buyingRequest(title, 'standing desks')
  expect(match('What standing desk should I buy?')).toBe(true)
  expect(match('Looking for standing desks under $400')).toBe(true)
  expect(match('First standing desk')).toBe(false)
  expect(match('Where can I buy replacement parts for a standing desk?')).toBe(false)
  expect(match('Standing desk owners: how often do you stand?')).toBe(false)
  expect(match('Best mechanical keyboard?')).toBe(false)
})

it('keeps only publisher releases mentioning the requested product and role', async () => {
  const { productPress } = await import('./product-contacts.js')
  const { publisherReader } = await import('./contact.js')
  const reader: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => ({
      type: 'text/html',
      status: 200,
      body:
        url.pathname === '/robots.txt'
          ? ''
          : url.pathname === '/search/news/'
            ? '<a href="/news-releases/a-1.html">A</a><a href="/news-releases/a-1.html">duplicate</a><a href="/news-releases/b-2.html">B</a><a href="https://other.example/news-releases/c-3.html">C</a>'
            : url.pathname.endsWith('a-1.html')
              ? 'Our head of marketing discussed footwear.'
              : 'A new footwear campaign.',
    }))
  const releases = await productPress(
    { role: 'head of marketing', product: 'shoe' },
    AbortSignal.timeout(500),
    reader,
  )
  expect(releases.map((r) => r.url)).toEqual(['https://www.prnewswire.com/news-releases/a-1.html'])
})

it('requires a published personal mailbox for the named speaker at the product brand', async () => {
  const { pressContacts } = await import('./product-contacts.js')
  const { publisherReader } = await import('./contact.js')
  let inbox = 'press@stride.example'
  const hosts: string[] = []
  const reader: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => {
      hosts.push(url.hostname)
      return {
        type: 'text/html',
        status: 200,
        body:
          url.pathname === '/robots.txt'
            ? ''
            : url.pathname === '/search/news/'
              ? '<a href="/news-releases/test-123.html">Test</a>'
              : url.pathname.includes('/news-releases/')
                ? 'News provided by Stride Nov 20, 2026. Our footwear range includes Stride shoes. “Hi,” said Jamie Green, Head of Marketing, Stride. Visit www.stride.example for details. Media contact pr@agency.example.'
                : 'Jamie Green – ' + inbox,
      }
    })
  const lookup = () =>
    pressContacts({ role: 'head of marketing', product: 'shoe' }, AbortSignal.timeout(500), reader)
  expect((await lookup()).rows).toEqual([])
  expect(hosts).toContain('www.stride.example')
  expect(hosts).not.toContain('agency.example')
  inbox = 'jamie.green@stride.example'
  expect((await lookup()).rows).toMatchObject([
    {
      name: 'Jamie Green',
      email: inbox,
      source: 'https://www.prnewswire.com/news-releases/test-123.html',
      directory: 'https://www.stride.example/',
    },
  ])
})

it('finds people through sector and company location without assigning that location to the person', async () => {
  const { sectorStaffBrief, sectorStaff } = await import('./sector-staff.js')
  const plan = sectorStaffBrief('List software engineers at healthcare companies in Boston')!
  expect(plan).toEqual({ role: 'software engineer', sector: 'healthcare', location: 'Boston' })
  expect(
    sectorStaffBrief(
      'List software engineers at healthcare companies in Boston with emails and phone',
    ),
  ).toBeUndefined()
  const record = {
    id: 'c',
    name: 'Example',
    market: 'Boston',
    source: 'https://directory.example/company',
    address: '',
    kind: 'healthcare',
    businessWebsite: 'https://company.example/',
    signal: '',
    checked: '',
  }
  const result = {
    mode: 'web' as const,
    criteria: { market: '', category: '', contact: 'Any' },
    rows: [record],
    screened: 1,
    sources: [],
    warnings: [],
  }
  const discover = vi.fn(async () => result)
  const found = await sectorStaff(
    plan,
    AbortSignal.timeout(500),
    undefined,
    discover,
    async () => ({
      ...result,
      rows: [
        {
          ...record,
          id: 'p',
          name: 'Sam Smith',
          market: '',
          kind: 'Software Engineer',
          source: 'https://company.example/team',
        },
      ],
    }),
  )
  expect(discover).toHaveBeenCalledWith(
    expect.objectContaining({ sector: 'healthcare', location: 'Boston' }),
  )
  expect(found.rows).toMatchObject([
    {
      id: 'p',
      market: '',
      organizationSource: record.source,
      source: 'https://company.example/team',
    },
  ])
})

it('uses only listed Canadian fintech employers with a matching city and a public website', async () => {
  const { canadianFintech } = await import('./canadian-fintech.js')
  const entry = {
    hidden: false,
    country: 'Canada',
    city: 'Toronto',
    slug: 'a'.repeat(32),
    startup_name: 'One',
    website: 'one.example',
  }
  const entities = [
    entry,
    { ...entry, city: 'Toronto North' },
    { ...entry, hidden: true },
    { ...entry, country: 'USA' },
    { ...entry, website: 'https://127.0.0.1' },
  ]
  const data = { props: { pageProps: { categories: [{ entities }] } } }
  const fetchDirectory = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(
      new Response(
        '<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify(data) + '</script>',
      ),
    )
  expect(await canadianFintech('toronto', AbortSignal.timeout(500), fetchDirectory)).toMatchObject([
    { name: 'One', businessWebsite: 'https://one.example' },
  ])
  expect(fetchDirectory).toHaveBeenCalledTimes(2)
  fetchDirectory.mockResolvedValueOnce(new Response(null, { status: 429 }))
  await expect(
    canadianFintech('toronto', AbortSignal.timeout(500), fetchDirectory),
  ).rejects.toThrow('Canadian fintech directory unavailable')
  expect(fetchDirectory).toHaveBeenCalledTimes(3)
})

it('reads named department members only from the matching employer’s public chart', async () => {
  const { publicChart, searchStaff } = await import('./staff-directory.js')
  const { publisherReader } = await import('./contact.js')
  const person = {
    __typename: 'LightPosition',
    isAdviser: false,
    fullName: 'Dana Cole',
    role: 'Senior Product Manager',
  }
  const employees = [
    person,
    { ...person, fullName: 'Casey C.' },
    { ...person, isAdviser: true, fullName: 'Ada Stone' },
    { ...person, fullName: 'Ari Gray', role: 'Product Marketing Manager' },
  ]
  const props = {
    initialCompany: {
      private: false,
      slug: 'acme',
      social: { websiteUrl: 'https://acme.example' },
    },
    initialTeams: [{ __typename: 'Team', members: employees }],
  }
  const reader: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => ({
      type: 'text/html',
      status: 200,
      body:
        url.pathname === '/robots.txt'
          ? ''
          : '<script id="__NEXT_DATA__" type="application/json">' +
            JSON.stringify({ props: { pageProps: props } }) +
            '</script>',
    }))
  const chart = new URL('https://theorg.com/org/acme')
  const check = (host: string) =>
    publicChart(
      new URL('https://' + host),
      new Set(['senior product manager']),
      AbortSignal.timeout(1000),
      reader,
      chart,
    )
  expect((await check('acme.example')).map((r) => r.name)).toEqual(['Dana Cole'])
  expect(await check('unrelated.example')).toEqual([])
  let releaseSite!: () => void
  const firstParty = new Promise<void>((resolve) => {
    releaseSite = resolve
  })
  let chartStarted!: () => void
  const started = new Promise<void>((resolve) => {
    chartStarted = resolve
  })
  const read: typeof publisherReader = (site, signal) => async (url) => {
    if (url.hostname === 'acme.example') {
      await firstParty
      throw Error('Employer site unavailable')
    }
    chartStarted()
    return reader(site, signal)(url)
  }
  const deadline = AbortSignal.timeout(1000)
  const run = searchStaff(
    { role: 'Senior Product Manager', address: 'https://acme.example', parallelChart: true },
    deadline,
    read,
  )
  try {
    expect(
      await Promise.race([
        started.then(() => true),
        new Promise<boolean>((resolve) =>
          deadline.addEventListener('abort', () => resolve(false), { once: true }),
        ),
      ]),
    ).toBe(true)
  } finally {
    releaseSite()
    await run
  }
  expect((await run).rows.map((row) => row.name)).toEqual(['Dana Cole'])
})

it('starts staff checks from the available directory and deduplicates late employers', async () => {
  const { sectorStaff } = await import('./sector-staff.js')
  const employer = {
    id: 'c',
    name: 'Example',
    kind: 'Fintech',
    market: 'Toronto',
    source: 'https://directory.example/one',
    businessWebsite: 'https://example.com',
    address: '',
    signal: '',
    checked: '',
  }
  const result = {
    mode: 'web' as const,
    criteria: { market: '', category: '', contact: 'Any' },
    rows: [employer],
    sources: [],
    warnings: [],
    screened: 1,
  }
  let release!: () => void
  const slow = new Promise<void>((resolve) => {
    release = resolve
  })
  const staff = vi.fn(async () => ({ ...result, rows: [] }))
  const run = sectorStaff(
    { role: 'product manager', sector: 'fintech', location: 'Toronto' },
    AbortSignal.timeout(2000),
    undefined,
    async () => {
      await slow
      return result
    },
    staff,
    async () => [employer],
  )
  try {
    await vi.waitFor(() => expect(staff).toHaveBeenCalledTimes(1), { timeout: 500 })
  } finally {
    release()
  }
  expect((await run).employerChecks).toMatchObject({
    discovered: 1,
    checked: 1,
    firstMatchMs: null,
  })
  expect(staff).toHaveBeenCalledTimes(1)
})

it('counts named people separately from confirmed work emails in sector searches', async () => {
  const { sectorStaffBrief, sectorStaff } = await import('./sector-staff.js')
  const plan = sectorStaffBrief(
    'List product managers at healthcare companies in Boston with a public work email address',
  )!
  expect(plan).toMatchObject({ location: 'Boston', requireEmail: true })
  const employer = {
    id: 'c',
    name: 'Acme',
    market: 'Boston',
    kind: 'Healthcare',
    businessWebsite: 'https://acme.example',
    address: '',
    source: 'https://directory.example/company',
    signal: '',
    checked: '',
  }
  const result = {
    mode: 'web' as const,
    criteria: { market: '', category: '', contact: 'Any' },
    rows: [employer],
    sources: [],
    warnings: [],
    screened: 1,
  }
  const people = [
    ['Sam Stone', 'sales@acme.example'],
    ['Jo Cole', 'jo.cole@other.example'],
    ['Rob Roy', 'rob.roy@acme.example'],
  ].map(([name, email]) => ({ ...employer, id: name, name, email, kind: 'Product Manager' }))
  const found = await sectorStaff(
    plan,
    AbortSignal.timeout(1000),
    undefined,
    async () => result,
    async () => ({ ...result, rows: people }),
    undefined,
    async (name) =>
      name === 'Jo Cole'
        ? { email: 'jo.cole@acme.example', source: 'https://acme.example/team' }
        : undefined,
  )
  expect(found.criteria.contact).toBe('Email')
  expect(found.rows.map((r) => r.email)).toEqual(['jo.cole@acme.example', 'rob.roy@acme.example'])
  expect(found.employerChecks).toMatchObject({
    named: 3,
    mailboxChecks: 2,
    mailboxErrors: 0,
    withWorkEmail: 2,
  })
})

it('limits freight phone matches to the requested named row and excludes shared numbers and fax', async () => {
  const { freightPhoneBrief, freightPhones } = await import('./freight-staff.js')
  const { publisherReader } = await import('./contact.js')
  const prompt = 'phone number for a sales director at a logistics company'
  expect(freightPhoneBrief(prompt)).toMatchObject({ role: 'sales director' })
  expect(freightPhoneBrief(prompt + ' in Toronto')).toBeUndefined()
  const reader: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => ({
      type: 'text/html',
      status: 200,
      body:
        url.pathname === '/robots.txt'
          ? ''
          : url.pathname === '/office-locator/'
            ? '<a href="/office-locator/test/">office</a>'
            : `
    <p>Office: <a href="tel:+12025550110">switchboard</a></p>
    <table><tr><th>Name &amp; Position</th><th>Contact</th></tr>
    <tr><td>Alex Stone - Sales Director, Board Member</td><td>Tel: <a href="tel:+12025550110">office</a><br>Fax: <a href="tel:+12025550111">fax</a><br>Direct: <a href="tel:+12025550112">direct</a></td></tr>
    <tr><td>Rob Cole - Financial Director</td><td>Tel: <a href="tel:+12025550115">work</a></td></tr></table>`,
    }))
  const found = await freightPhones(freightPhoneBrief(prompt)!, AbortSignal.timeout(500), reader)
  expect(found.rows.map((r) => [r.name, r.phone])).toEqual([['Alex Stone', '+12025550112']])
  expect(found.directoryChecks).toEqual({
    pagesMentioningRole: 1,
    staffEntries: 2,
    roleEntries: 1,
    withPhone: 1,
  })
})

it('keeps a scoped freight search on the requested country page, even after a redirect', async () => {
  const { freightPhoneBrief, freightPhones } = await import('./freight-staff.js')
  const { publisherReader } = await import('./contact.js')
  const paths: string[] = []
  const reader: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => {
      paths.push(url.pathname)
      return url.pathname === '/office-locator/france/'
        ? { status: 301, type: 'text/html', location: '/office-locator/poland/', body: '' }
        : { status: 200, type: 'text/html', body: '' }
    })
  const plan = freightPhoneBrief(
    'Phone number for a branch manager at a logistics company in France',
  )!
  const found = await freightPhones(plan, AbortSignal.timeout(500), reader)
  expect(found.criteria.market).toBe('France')
  expect(found.rows).toHaveLength(0)
  expect(found.screened).toBe(0)
  expect(paths).not.toContain('/office-locator/')
})

it('uses a second country directory and attributes only the requested person’s direct number', async () => {
  const { freightPhones } = await import('./freight-staff.js')
  const { publisherReader } = await import('./contact.js')
  const field = (key: string, value: string) =>
    '<p class="company-title">' + key + ':</p><p class="company-content">' + value + '</p>'
  const reader: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => {
      let body = ''
      if (url.pathname === '/companies.html') {
        body =
          '<a href="company/belgium/test.html">Company</a><a href="company/france/test.html">Other</a>'
      } else if (url.pathname === '/company/belgium/test.html') {
        body =
          field('Phone', '111111111') +
          field('Name', 'Ms. Ada Lake') +
          field('Title', 'Sales Director') +
          field('Name', 'Mr. Alex Green') +
          field('Title', 'Sales Director') +
          field('Direct Line', '+32 123456789')
      }
      return { status: 200, type: 'text/html', body }
    })
  const result = await freightPhones(
    { role: 'sales director', market: 'Belgium' },
    AbortSignal.timeout(500),
    reader,
    true,
  )
  expect(result.rows.map((p) => [p.name, p.phone])).toEqual([['Alex Green', '+32 123456789']])
  expect(result.screened).toBe(2)
})

it('keeps a published phone with its named contact and rejects a neighboring department line', async () => {
  const { publisherReader } = await import('./contact.js')
  const { staffBrief, searchStaff } = await import('./staff-directory.js')
  const plan = staffBrief(
    'Find the sales director on https://employer.example/team with a direct phone',
  )!
  const html =
    '<p>Ada Lake – Sales Director<br>Mobile: +33 1 23 45 67 89</p>' +
    '<p>Ben Field – Sales Director</p><p>Booking<br>Tel. +33 1 23 45 67 88</p>'
  const reader: typeof publisherReader = (url, signal) =>
    publisherReader(url, signal, async (u) => ({
      status: 200,
      type: 'text/html',
      body: u.pathname === '/robots.txt' ? '' : html,
    }))
  const result = await searchStaff(plan, AbortSignal.timeout(500), reader)
  expect(result.criteria.contact).toBe('Phone')
  expect(result.rows.map((p) => [p.name, p.phone])).toEqual([['Ada Lake', '+33123456789']])
})

it('applies the headcount range before a sector decision-maker lookup', async () => {
  const { sectorStaffBrief, sectorStaff } = await import('./sector-staff.js')
  const plan = sectorStaffBrief(
    'Find heads of marketing at fintech companies in US with 51 to 200 employees with a work email',
  )!
  expect(plan).toMatchObject({
    role: 'head of marketing',
    sector: 'fintech',
    size: { min: 51, max: 200 },
    requireEmail: true,
  })
  const discover = vi.fn(async () => ({
    rows: [],
    warnings: [],
    screened: 0,
    sources: [],
    mode: 'web' as const,
    criteria: { market: 'US', category: 'YC startup directory', contact: 'Any' },
  }))
  const extra = vi.fn(async () => [])
  await sectorStaff(plan, AbortSignal.timeout(500), undefined, discover, undefined, extra)
  expect(discover.mock.calls[0]).toEqual([expect.objectContaining({ size: { min: 51, max: 200 } })])
  expect(extra).not.toHaveBeenCalled()
})

it('requires employer domain identity before using the funding profile, including a documented former name', async () => {
  const { latestFundingRound } = await import('./company-funding.js')
  const { publisherReader } = await import('./contact.js')
  const reader: typeof publisherReader = (url, signal) =>
    publisherReader(url, signal, async (u) => {
      const body =
        u.pathname === '/about/'
          ? 'Acme, formerly Blue Company (blue.example), is a software business.'
          : u.pathname === '/company/blue-company/financials'
            ? '<a href="https://blue.example">Website</a> Blue Company’s latest funding round was a Series A for $2M.'
            : '<a href="https://unrelated.example">Website</a> Acme’s latest funding round was a Series D for $1M.'
      return { status: 200, type: 'text/html', body: u.pathname === '/robots.txt' ? '' : body }
    })
  expect(
    await latestFundingRound('Acme', 'https://acme.example', AbortSignal.timeout(500), reader),
  ).toMatchObject({ round: 'Series A', identitySource: 'https://acme.example/about/' })
  expect(
    await latestFundingRound('Other', 'https://acme.example', AbortSignal.timeout(500), reader),
  ).toBeUndefined()
})

it('returns a published mailbox from an indexed employer staff page using only name and domain', async () => {
  const { findNamedMailbox, namedMailboxBrief } = await import('./product-contacts.js')
  const { publisherReader } = await import('./contact.js')
  const visited: string[] = []
  const reader: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (u) => {
      visited.push(u.href)
      return {
        status: 200,
        type: 'text/html',
        body:
          u.pathname === '/team'
            ? 'Jordan Lake (jordan@employer.example) Other Person (other@employer.example)'
            : '',
      }
    })
  const web = async () => [
    { url: 'https://fake-employer.example/team' },
    { url: 'https://staff.employer.example/team' },
  ]
  const plan = namedMailboxBrief('Find the work email for Jordan Lake at employer.example')!
  const result = await findNamedMailbox(plan, AbortSignal.timeout(500), reader, web)
  expect(result.rows.map((r) => [r.name, r.email, r.source])).toEqual([
    ['Jordan Lake', 'jordan@employer.example', 'https://staff.employer.example/team'],
  ])
  expect(visited.some((u) => u.includes('fake-employer'))).toBe(false)
  expect(
    (
      await findNamedMailbox(
        { ...plan, name: 'Jordan Reed' },
        AbortSignal.timeout(500),
        reader,
        web,
      )
    ).rows,
  ).toEqual([])
  expect(
    namedMailboxBrief('Find the work email for the sales director at employer.example'),
  ).toBeUndefined()
})

it('resolves a unique roster middle initial and rejects a shared mailbox alias', async () => {
  const { findNamedMailbox } = await import('./product-contacts.js')
  const { publisherReader } = await import('./contact.js')
  async function find(names: string[]) {
    const reader: typeof publisherReader = (site, signal) =>
      publisherReader(site, signal, async (url) => ({
        status: 200,
        type: 'text/html',
        body:
          url.pathname === '/robots.txt'
            ? ''
            : names
                .map((name) => '<div><h3>' + name + '</h3><p>Research Director</p></div>')
                .join('') + '<a href="mailto:jreed@roster.example">Email</a>',
      }))
    return (
      await findNamedMailbox(
        { name: 'Jordan Reed', domain: 'roster.example' },
        AbortSignal.timeout(500),
        reader,
      )
    ).rows
  }
  expect((await find(['Jordan F. Reed']))[0]?.email).toBe('jreed@roster.example')
  expect(await find(['Jordan F. Reed', 'Jordan R. Reed'])).toEqual([])
  expect(await find(['Jordan F. Reed', 'Jamie Reed'])).toEqual([])
})

it('releases pending employer pages when the preferred staff directory supplies a mailbox', async () => {
  const { publishedStaffMailbox } = await import('./product-contacts.js')
  const { publisherReader } = await import('./contact.js')
  let cancelled = false
  const reader: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => {
      if (url.pathname === '/contact') {
        await new Promise<void>((_, reject) =>
          signal.addEventListener(
            'abort',
            () => {
              cancelled = true
              reject(signal.reason)
            },
            { once: true },
          ),
        )
      }
      return {
        status: 200,
        type: 'text/html',
        body:
          url.pathname === '/'
            ? '<a href="/contact">Office</a><a href="/team">Team</a>'
            : url.pathname === '/team'
              ? 'Jordan Lake (jlake@office.example)'
              : '',
      }
    })
  const proof = await publishedStaffMailbox(
    'Jordan Lake',
    'https://office.example',
    AbortSignal.timeout(2000),
    reader,
  )
  expect(proof?.email).toBe('jlake@office.example')
  expect(cancelled).toBe(true)
})

it('understands possessive email requests without silently dropping extra contacts or people', async () => {
  const { namedMailboxBrief } = await import('./product-contacts.js')
  expect(namedMailboxBrief("What's André Bouffioux’s business email at employer.example?")).toEqual(
    { name: 'André Bouffioux', domain: 'employer.example' },
  )
  expect(namedMailboxBrief("Find me Jean O’Connor's email address from employer.example")).toEqual({
    name: 'Jean O’Connor',
    domain: 'employer.example',
  })
  for (const brief of [
    'What’s the marketing director’s email at employer.example?',
    'What’s Jean Reed’s email and phone at employer.example?',
    'What’s Jean Reed and Pat Lee’s email at employer.example?',
    "What’s Jean Reed’s email at employer.example if she's still VP?",
  ])
    expect(namedMailboxBrief(brief)).toBeUndefined()
})

it('keeps batch mailbox inputs distinct, names misses and withholds cross-person collisions', async () => {
  const { batchMailboxBrief, findBatchMailboxes } = await import('./product-contacts.js')
  const { publisherReader } = await import('./contact.js')
  const prompt =
    'Find work emails for Jordan Reed at example.org; Jamie Reed at example.org; Jordan Reed at example.org; Pat Lee at other.example; Marie Jones at absent.example'
  const people = batchMailboxBrief(prompt)!
  expect(people).toHaveLength(4)
  expect(batchMailboxBrief(prompt + ' with direct phones')).toBeUndefined()
  const reader: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => ({
      status: 200,
      type: 'text/html',
      body:
        url.pathname === '/robots.txt'
          ? ''
          : url.host === 'example.org'
            ? 'Jordan Reed and Jamie Reed. Published contact jreed@example.org.'
            : url.host === 'other.example'
              ? 'Pat Lee (plee@other.example)'
              : '',
    }))
  const result = await findBatchMailboxes(people, AbortSignal.timeout(500), reader)
  expect(result.screened).toBe(4)
  expect(result.rows.map((row) => row.name)).toEqual(['Pat Lee'])
  expect(result.warnings).toHaveLength(3)
  expect(result.warnings.join(' ')).toContain('Marie Jones at absent.example')
  expect(result.warnings.join(' ')).toContain('Jordan Reed: Published address also matched')
})

it('joins role evidence and a separately published individual address on an employer contact page', async () => {
  const { publisherReader } = await import('./contact.js')
  const read: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => ({
      status: 200,
      type: 'text/html',
      body:
        url.pathname === '/robots.txt'
          ? ''
          : url.pathname === '/contact'
            ? 'Bea Stone (bea.stone@acme.example)'
            : url.hostname === 'acme.example'
              ? '<a href="/contact">Contact</a><div class="team-card"><span class="team-name">Bea Stone</span><span class="team-role">Head of Marketing</span></div>'
              : '',
    }))
  const result = await internetSearch(
    'Find the Head of Marketing at acme.example with a work email',
    async () => [],
    undefined,
    undefined,
    undefined,
    read,
  )
  expect(result.rows).toMatchObject([
    {
      name: 'Bea Stone',
      kind: 'Head of Marketing',
      email: 'bea.stone@acme.example',
      directory: 'https://acme.example/',
      source: 'https://acme.example/contact',
    },
  ])
})

it('uses a work mailbox on the role page without fetching the employer again', async () => {
  const { publisherReader } = await import('./contact.js')
  const pages: string[] = []
  const read: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => {
      pages.push(url.href)
      return {
        status: 200,
        type: 'text/html',
        body:
          url.pathname === '/robots.txt'
            ? ''
            : url.pathname === '/'
              ? '<a href="/about/our-staff">Staff</a>'
              : '<div class="team-card"><span class="team-name">Bea Stone</span><span class="team-role">Vice President, Partnerships</span></div><a href="mailto:bstone@acme.example">Email Bea Stone</a>',
      }
    })
  const found = await internetSearch(
    'Find the Vice President, Partnerships at acme.example with a work email',
    async () => [],
    undefined,
    undefined,
    undefined,
    read,
  )
  expect(found.rows).toMatchObject([
    {
      name: 'Bea Stone',
      email: 'bstone@acme.example',
      source: 'https://acme.example/about/our-staff',
    },
  ])
  expect(pages.filter((url) => url === 'https://acme.example/')).toHaveLength(1)
})

it('requires an employer link, a named contact and employer corroboration for a different mail domain', async () => {
  const { tradeDirectoryMailbox } = await import('./product-contacts.js')
  const { publisherReader } = await import('./contact.js')
  const find = (linkedEmployer: string, legalHost: string, person = 'Jane Doe') => {
    const reader: typeof publisherReader = (site, signal) =>
      publisherReader(site, signal, async (u) => ({
        status: 200,
        type: 'text/html',
        body:
          u.pathname === '/robots.txt'
            ? ''
            : u.searchParams.has('s')
              ? '<a href="/listing/company-listed-name/">Company</a>'
              : u.hostname === 'www.abfjournal.com'
                ? '<a href="' +
                  linkedEmployer +
                  '">Website</a><div class="team-card"><span class="team-name">Jane Doe</span><span class="team-role">VP Marketing</span><a href="mailto:jane.doe@acme.org">Email</a></div>'
                : '<a href="https://' + legalHost + '/privacy">Privacy</a>',
      }))
    return tradeDirectoryMailbox(person, 'acme.example', AbortSignal.timeout(500), reader)
  }
  expect((await find('https://acme.example', 'legal.acme.org'))?.email).toBe('jane.doe@acme.org')
  expect(await find('https://acme.example', 'legal.unrelated.org')).toBeUndefined()
  expect(await find('https://acme.example.unrelated.org', 'legal.acme.org')).toBeUndefined()
  expect(await find('https://acme.example', 'legal.acme.org', 'Jim Doe')).toBeUndefined()
})

it('requires the issuer, employer link, recent date and explicit media contact on a wire release', async () => {
  const { companyReleases } = await import('./company-releases.js')
  const { publisherReader } = await import('./contact.js')
  const run = (
    email: string,
    issuer = 'Acme',
    age = 1,
    contact = 'Bea Stone',
    host = 'acme.example',
  ) => {
    const reader: typeof publisherReader = (site, signal) =>
      publisherReader(site, signal, async (url) => ({
        status: 200,
        type: 'text/html',
        body:
          url.pathname === '/robots.txt'
            ? ''
            : url.pathname === '/search/news/'
              ? '<a href="/news-releases/new-product-1234.html">Release</a>'
              : '<script type="application/ld+json">' +
                JSON.stringify({
                  '@type': 'NewsArticle',
                  headline: 'New product',
                  datePublished: new Date(Date.now() - age * 86400000).toISOString(),
                }) +
                '</script>' +
                '<p>News provided by ' +
                issuer +
                ' Jul 15, 2026</p><a href="https://' +
                host +
                '">Company</a><p>Media Contact ' +
                contact +
                ', ' +
                email +
                '</p>',
      }))
    return companyReleases('acme.example', AbortSignal.timeout(500), reader, 'Bea Stone')
  }
  expect((await run('bea.stone@acme.example'))[0]?.email).toBe('bea.stone@acme.example')
  expect((await run('[email protected]'))[0]).toMatchObject({
    title: 'New product',
    email: undefined,
  })
  expect(await run('bea.stone@acme.example', 'Other')).toEqual([])
  expect(await run('bea.stone@acme.example', 'Acme', 366)).toEqual([])
  expect(await run('bea.stone@acme.example', 'Acme', 1, 'Other Person')).toEqual([])
  expect(
    await run('bea.stone@acme.example', 'Acme', 1, 'Bea Stone', 'acme.example.invalid'),
  ).toEqual([])
})

it('checks dated employer announcement articles without counting tutorials or external links', async () => {
  const { employerAnnouncements } = await import('./company-releases.js')
  const { publisherReader } = await import('./contact.js')
  const paths: string[] = []
  const reader: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => {
      paths.push(url.pathname)
      const body =
        url.pathname === '/'
          ? '<a href="/blog">Blog</a>'
          : url.pathname === '/blog'
            ? '<a href="/blog/acme-launches-tool">Launch</a><a href="/blog/acme-tutorial">Guide</a><a href="https://other.example/blog/acme-launches-product">Other</a><a href="/blog/acme-launches-old">Archive</a>'
            : '<script type="application/ld+json">' +
              JSON.stringify({
                '@type': 'BlogPosting',
                headline: 'Acme launches tool',
                datePublished: url.pathname.endsWith('old')
                  ? '2010-03-01'
                  : new Date(Date.now() - 86400000).toISOString(),
              }) +
              '</script>'
      return { status: 200, type: 'text/html', body: url.pathname === '/robots.txt' ? '' : body }
    })
  const sources = await employerAnnouncements('acme.example', AbortSignal.timeout(500), reader)
  expect(sources.map((s) => s.url)).toEqual(['https://acme.example/blog/acme-launches-tool'])
  expect(paths).not.toContain('/blog/acme-tutorial')
  expect(paths).not.toContain('/blog/acme-launches-product')
})

it('follows a newsroom wire link only when the release identifies the employer as issuer', async () => {
  const { employerAnnouncements } = await import('./company-releases.js')
  const { publisherReader } = await import('./contact.js')
  const reader: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => {
      let body = ''
      if (url.pathname === '/') body = '<a href="/newsroom">Press</a>'
      if (url.pathname === '/newsroom')
        body =
          '<a href="https://www.prnewswire.com/news-releases/partner-1234.html">Partner</a><a href="https://www.prnewswire.com/news-releases/product-1235.html?source=site">Product</a>'
      if (url.pathname.endsWith('.html')) {
        const issuer = url.pathname.includes('partner') ? 'Partner' : 'Acme'
        body =
          '<p>News provided by ' +
          issuer +
          ' Jul 15, 2026</p><a href="https://acme.example">Acme</a><script type="application/ld+json">' +
          JSON.stringify({
            '@type': 'NewsArticle',
            headline: 'New product',
            datePublished: new Date(Date.now() - 86400000).toISOString(),
          }) +
          '</script>'
      }
      return { status: 200, type: 'text/html', body }
    })
  const sources = await employerAnnouncements('acme.example', AbortSignal.timeout(500), reader)
  expect(sources.map((s) => s.url)).toEqual([
    'https://www.prnewswire.com/news-releases/product-1235.html',
  ])
})

it('carries the selected company cohort into the requested person and contact checks', async () => {
  const { sectorStaff, sectorStaffBrief } = await import('./sector-staff.js')
  const prefix = 'Find 3 YC companies like stripe.com, then find the CEO at each company'
  const plan = sectorStaffBrief(prefix + ' with a direct phone number')!
  expect(plan).toMatchObject({
    role: 'ceo',
    requirePhone: true,
    cohort: { seed: 'stripe.com', limit: 3 },
  })
  expect(sectorStaffBrief(prefix + ' with a verified work email')).toBeUndefined()
  const template = {
    mode: 'web' as const,
    criteria: { market: '', category: '', contact: 'Any' },
    screened: 1,
    warnings: [],
    sources: [],
  }
  const company = {
    name: 'Example',
    id: 'c1',
    source: 'https://directory.example/acme',
    businessWebsite: 'https://acme.example',
    market: 'Boston',
    signal: '',
    kind: 'Company',
    address: '',
    checked: '',
  }
  const discover = vi.fn(async () => ({ ...template, rows: [company] }))
  const staff = vi.fn(async () => ({
    ...template,
    rows: [
      { ...company, id: 'p1', name: 'Lee May', phone: '+16175550101' },
      { ...company, id: 'p2', name: 'Alex Ray' },
    ],
  }))
  const result = await sectorStaff(plan, AbortSignal.timeout(500), undefined, discover, staff)
  expect(discover).toHaveBeenCalledWith(plan.cohort)
  expect(staff.mock.calls[0]).toContainEqual({
    role: 'ceo',
    address: 'https://acme.example',
    requirePhone: true,
  })
  expect(result.rows.map((row) => [row.name, row.phone, row.organizationSource])).toEqual([
    ['Lee May', '+16175550101', company.source],
  ])
})

it('recovers the requested executive from a newsroom portrait roster with matching name labels', async () => {
  const { publisherReader } = await import('./contact.js')
  const { searchStaff } = await import('./staff-directory.js')
  const reader: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => ({
      type: 'text/html',
      status: 200,
      body:
        url.pathname === '/'
          ? '<a href="/company/press">Newsroom</a>'
          : url.pathname === '/company/press'
            ? '<ul><li><img alt="Portrait of Jo Sample"><div><p>Jo Sample</p><p>Chief Executive Officer</p></div></li><li><img alt="Portrait of Different Person"><p>Alex Sample</p><p>Chief Executive Officer</p></li></ul>'
            : '',
    }))
  const result = await searchStaff(
    { role: 'CEO', address: 'https://acme.example', allowChart: false },
    AbortSignal.timeout(500),
    reader,
  )
  expect(result.rows.map((r) => [r.name, r.kind, r.source])).toEqual([
    ['Jo Sample', 'Chief Executive Officer', 'https://acme.example/company/press'],
  ])
})

it('keeps company contact requirements distinct from personal work email', async () => {
  const { sectorStaffBrief } = await import('./sector-staff.js')
  const lead = 'Find 3 YC companies like stripe.com, then find the CEO'
  for (const brief of [
    lead + ' and a public company email or phone at each company',
    lead + ' at each company with a public company email or phone',
  ]) {
    expect(sectorStaffBrief(brief)).toMatchObject({ role: 'ceo', businessChannel: 'either' })
    expect(sectorStaffBrief(brief)?.requireEmail).toBeUndefined()
  }
  expect(sectorStaffBrief(lead + ' at each company with a work email')).toMatchObject({
    role: 'ceo',
    requireEmail: true,
  })
  expect(
    sectorStaffBrief(lead + ' and a company email at each company with a work email'),
  ).toBeUndefined()
})

it('counts only recent original posts belonging to the resolved company handle', async () => {
  const { companyPosts, companyPostsBrief } = await import('./company-posts.js')
  const did = 'did:plc:' + 'a'.repeat(24)
  const timestamp = '2026-11-26T10:00:00Z'
  const post = {
    uri: 'at://' + did + '/app.bsky.feed.post/one',
    author: { did, handle: 'firm.example' },
    record: { $type: 'app.bsky.feed.post', createdAt: timestamp, text: 'An update' },
  }
  const feed = [
    { post },
    { post, reason: { $type: 'app.bsky.feed.defs#reasonRepost' } },
    { post: { ...post, uri: post.uri + '2', record: { ...post.record, reply: {} } } },
    { post: { ...post, uri: post.uri + '3', author: { did, handle: 'other.example' } } },
    { post: { ...post, uri: post.uri + '4', record: { ...post.record, createdAt: '2025-11-25' } } },
    { post: { ...post, uri: post.uri + '5', labels: [{ val: '!hide' }] } },
    { post },
    { post: { ...post, uri: post.uri.replace(did, 'did:web:other.example') } },
  ]
  const result = await companyPosts(
    companyPostsBrief('Find 5 recent Bluesky posts from firm.example')!,
    AbortSignal.timeout(500),
    async (url) => (url.pathname.endsWith('resolveHandle') ? { did } : { feed }),
    Date.parse(timestamp),
  )
  expect(result.sources.map((source) => source.url)).toEqual([
    'https://bsky.app/profile/' + did + '/post/one',
  ])
  expect(result.warnings).toEqual([])
  for (const [phrase, count] of [
    ['UPDATE', 1],
    ['hiring', 0],
  ] as const) {
    const plan = companyPostsBrief(
      'Find Bluesky posts from firm.example mentioning "' + phrase + '"',
    )!
    const filtered = await companyPosts(
      plan,
      AbortSignal.timeout(500),
      async (url) => (url.pathname.endsWith('resolveHandle') ? { did } : { feed }),
      Date.parse(timestamp),
    )
    expect(filtered.sources).toHaveLength(count)
  }
  expect(companyPostsBrief('Find Bluesky posts from firm.example mentioning " "')).toBeUndefined()
  expect(result.screened).toBe(8)
})

it('checks proposal type, publication, deadline and buyer contact before counting distinct buyers', async () => {
  const { canadianProposalRows, proposalBrief } = await import('./proposal-buyers.js')
  const plan = proposalBrief(
    'Find organizations asking for a website redesign this week with a public email or phone',
  )!
  const header =
    'tenderStatus-appelOffresStatut-eng,noticeType-avisType-eng,title-titre-eng,tenderClosingDate-appelOffresDateCloture,publicationDate-datePublication,contractingEntityName-nomEntitContractante-eng,contactInfoEmail-informationsContactCourriel,contactInfoPhone-contactInfoTelephone,noticeURL-URLavis-eng,referenceNumber-numeroReference'
  const good =
    'Open,Request for Proposal,"Website redesign, phase ""two""",2026-12-01,2026-11-23,Example Council,rfp@example.org,,https://example.org/notice,123'
  const rows = [
    good,
    good,
    good.replace('11-23', '11-17'),
    good.replace('12-01', '11-25'),
    good.replace('Open', 'Closed'),
    good.replace('Request for Proposal', 'Request for Information'),
    good.replace('rfp@example.org', ''),
    good.replace('Website redesign', 'Website hosting'),
    good.replace('https://example.org', 'file:///tmp'),
  ]
  const result = canadianProposalRows(
    [header, ...rows].join('\r\n'),
    plan,
    new Date('2026-11-26T09:00:00Z'),
  )
  expect(result.rows).toHaveLength(1)
  expect(result.screened).toBe(rows.length)
  expect(result.rows[0].signal).toContain('Website redesign, phase "two"')
  expect(
    proposalBrief(
      'Find organizations with open requests for software in Spain proposals and a public email or phone',
    ),
  ).toBeUndefined()
})

it('qualifies a buyer-issued redesign request only inside its actual submission window', async () => {
  const { designNotice } = await import('./us-design-proposals.js')
  const now = new Date('2026-11-26T05:00:00Z')
  const page = {
    url: new URL('https://city.example/rfp/website-redesign'),
    links: [],
    text: 'Website Redesign and Migration Services The City of Example seeks proposals for a new website. RFP released: November 18, 2026. Proposals due: December 7, 2026. Proposals must be submitted by email to bids@city.example.',
  }
  expect(designNotice(page, false, now)?.name).toBe('City of Example')
  expect(designNotice(page, false, now)?.email).toBe('bids@city.example')
  expect(designNotice(page, true, now)).toBeUndefined()
  expect(
    designNotice({ ...page, text: page.text.replace('November 18', 'November 24') }, true, now)
      ?.name,
  ).toBe('City of Example')
  for (const change of [
    page.text.replace('December 7', 'November 25'),
    page.text + ' RFP has been withdrawn.',
    page.text.replace('bids@city.example', 'bids@unrelated.example'),
  ])
    expect(designNotice({ ...page, text: change }, false, now)).toBeUndefined()
})

it('reads a PDF submission block addressed to a named officer and excludes an undated weekly result', async () => {
  const { designNotice } = await import('./us-design-proposals.js')
  const text =
    'Website redesign\nThe Example Council (EC) seeks a qualified vendor.\nProposal Submission Deadline: December 15, 2026\nSubmit proposals electronically no later than December 15, 2026 to:\nJ Doe, Communications Specialist\nbids@council.example\nQuestions: admin@council.example'
  const page = { text, links: [], url: new URL('https://council.example/vendor.pdf') }
  const now = new Date('2026-11-26')
  expect(designNotice(page, false, now)).toMatchObject({
    name: 'Example Council',
    email: 'bids@council.example',
  })
  expect(designNotice(page, true, now)).toBeUndefined()
  expect(
    designNotice(
      { ...page, text: text.replace('bids@council.example', 'through the portal') },
      false,
      now,
    ),
  ).toBeUndefined()
})

it('screens public creator samples with strict thresholds and includes original media-only posts', async () => {
  const { creatorFits, creatorBrief, screenCreators } = await import('./creator-screen.js')
  expect(creatorFits(10000, false, 12, 5)).toBe(false)
  expect(creatorFits(10001, false, 12, 1)).toBe(false)
  expect(creatorFits(20000, true, 12, 5)).toBe(false)
  expect(
    creatorBrief('Screen Bluesky accounts @example.org and @example.org for partnership fit'),
  ).toEqual(['example.org'])
  const did = 'did:plc:' + 'a'.repeat(24),
    handle = 'example.org'
  const result = await screenCreators([handle], AbortSignal.timeout(500), async (url) => {
    if (url.pathname.endsWith('getProfile')) return { did, handle, followersCount: 20000 }
    if (url.pathname.endsWith('resolveHandle')) return { did }
    return {
      feed: [
        {
          post: {
            author: { did, handle },
            uri: 'at://' + did + '/app.bsky.feed.post/one',
            likeCount: 220,
            replyCount: 20,
            record: {
              $type: 'app.bsky.feed.post',
              text: '',
              embed: { $type: 'app.bsky.embed.images' },
              createdAt: new Date(Date.now() - 60000).toISOString(),
            },
          },
        },
      ],
    }
  })
  expect(result.rows).toHaveLength(1)
  expect(result.rows[0].signal).toContain('1.20%')
})

it('keeps niche, country, follower range and engagement constraints on a creator discovery brief', async () => {
  const { creatorNicheBrief, matchesCreatorBio } = await import('./creator-niche.js')
  const text =
    'Find 25 US fitness creators on Bluesky with 50k to 500k followers and engagement above 3%'
  const plan = creatorNicheBrief(text)!
  expect(plan).toMatchObject({ limit: 25, us: true, min: 50000, max: 500000, engagement: 3 })
  const check = (description: string) =>
    matchesCreatorBio({ did: 'did:web:example.org', handle: 'example.org', description }, plan)
  expect(check('Personal trainer 📍Austin, TX')).toBe(true)
  expect(check('Fitness coach based in the United States.')).toBe(true)
  expect(check('Personal trainer with clients in the US.')).toBe(false)
  expect(check('Personal trainer from the US, now based in London.')).toBe(false)
  expect(check('Fitness coach | 🌲 Portland, Oregon')).toBe(true)
  expect(check('Fitness coach\nBased in Bend, Oregon. Serving clients worldwide.')).toBe(true)
  expect(check('Fitness coach | Serving Portland, Oregon')).toBe(false)
  expect(check('Fitness coach | Portland, Australia')).toBe(false)
  expect(check('Fitness coach | Tbilisi, Georgia')).toBe(false)
  expect(check('US-based fan account for my favorite fitness coach')).toBe(false)
  expect(creatorNicheBrief(text.replace('500k', '5k'))).toBeUndefined()
})

it('qualifies starter pack members individually and preserves valid lists when another list fails', async () => {
  const { creatorNicheBrief, discoverCreators } = await import('./creator-niche.js')
  const plan = creatorNicheBrief(
    'Find 2 illustrators on Bluesky with 10k to 500k followers and engagement above 1%',
  )!
  const did = 'did:plc:' + 'a'.repeat(24),
    handle = 'example.org',
    base = 'at://' + did + '/app.bsky.graph.list/'
  const profile = {
    did,
    handle,
    displayName: 'Example Studio',
    followersCount: 12000,
    description: 'Illustrator for books.',
  }
  const result = await discoverCreators(plan, AbortSignal.timeout(1000), async (url) => {
    const method = url.pathname.split('.').at(-1)
    switch (method) {
      case 'searchActors':
        return { actors: [] }
      case 'searchStarterPacks':
        return { starterPacks: ['1', '1', '2'].map((k) => ({ record: { list: base + k } })) }
      case 'getList':
        if (url.searchParams.get('list') !== base + '1') throw Error('offline')
        return {
          list: { uri: base + '1' },
          items: [
            { subject: profile },
            {
              subject: {
                ...profile,
                did: 'did:web:other.example',
                handle: 'other.example',
                description: 'A music fan',
              },
            },
          ],
        }
      case 'getProfiles':
        expect(url.searchParams.getAll('actors')).toEqual([did])
        return { profiles: [profile] }
      case 'resolveHandle':
        return { did }
      case 'getAuthorFeed':
        return {
          feed: [
            {
              post: {
                author: { did, handle },
                uri: 'at://' + did + '/app.bsky.feed.post/a',
                likeCount: 144,
                replyCount: 2,
                record: {
                  $type: 'app.bsky.feed.post',
                  text: 'New illustration',
                  createdAt: new Date(Date.now() - 60000).toISOString(),
                },
              },
            },
          ],
        }
      default:
        throw Error('Unexpected call: ' + method)
    }
  })
  expect(result.rows.map((r) => r.name)).toEqual(['Example Studio'])
  expect(result.screened).toBe(2)
  expect(result.watchlistReady).toBe(false)
  expect(result.warnings).toContain('Some public starter-pack lists were unavailable.')
})

it('honors business contact labels and channel requirements on creator briefs', async () => {
  const { creatorContact } = await import('./creator-screen.js')
  const { creatorNicheBrief } = await import('./creator-niche.js')
  const query = 'Find 5 illustrators on Bluesky with 10k to 500k followers and engagement above 1%'
  expect(creatorNicheBrief(query + ' and a public business email or phone')?.contact).toBe('either')
  expect(creatorNicheBrief(query + ' with email and phone')?.contact).toBe('both')
  expect(creatorNicheBrief(query + ' with email but no agencies')).toBeUndefined()
  expect(
    creatorContact('Illustrator | Contact: studio@example.org\nBusiness phone: +1 212 555 0100'),
  ).toEqual({ email: 'studio@example.org', phone: '+1 212 555 0100' })
  expect(
    creatorContact(
      'Do not contact: help@example.org | my client: somebody@example.org | Phone a friend: 123456789',
    ).email,
  ).toBeUndefined()
  expect(creatorContact('Email: one@example.org | Email: two@example.org').email).toBeUndefined()
})

it('uses the creator’s own linked contact page and drops third-party and negated contacts', async () => {
  const { portfolioEmail } = await import('./creator-niche.js')
  const { publisherReader } = await import('./contact.js')
  const profile = {
    did: 'did:web:example.org',
    handle: 'example.org',
    displayName: 'Example Artist',
    description: 'Illustrator\nPortfolio: https://exampleartist.com',
  }
  let body = 'Do not contact me at old@example.org. Reach out at art@example.org.'
  const reader: typeof publisherReader = (url, signal) =>
    publisherReader(url, signal, async (page) => ({
      status: 200,
      type: page.pathname === '/robots.txt' ? 'text/plain' : 'text/html',
      body:
        page.pathname === '/robots.txt'
          ? ''
          : page.pathname === '/'
            ? '<a href="/about">About</a>'
            : body,
    }))
  const signal = AbortSignal.timeout(1000)
  expect(await portfolioEmail(profile, signal, reader)).toEqual({
    email: 'art@example.org',
    source: 'https://exampleartist.com/about',
  })
  body = 'Do not contact me at old@example.org.'
  expect(await portfolioEmail(profile, signal, reader)).toBeUndefined()
  expect(
    await portfolioEmail(
      { ...profile, description: 'Portfolio: https://someoneelse.com' },
      signal,
      reader,
    ),
  ).toBeUndefined()
})

it('searches by profession and contact without imposing unrequested audience filters', async () => {
  const { creatorNicheBrief } = await import('./creator-niche.js')
  const { screenCreators } = await import('./creator-screen.js')
  const plan = creatorNicheBrief('Find me 5 Bluesky photographers with a public email')!
  expect(plan).toMatchObject({
    limit: 5,
    niche: 'photographers',
    contact: 'email',
    min: 0,
    engagement: undefined,
  })
  expect(
    creatorNicheBrief('Show illustrators on Bluesky with engagement above 2%')?.engagement,
  ).toBe(2)
  expect(creatorNicheBrief('Find 5 Bluesky photographers in Paris with email')).toBeUndefined()
  const result = await screenCreators(
    ['creator.example'],
    AbortSignal.timeout(500),
    async (url) => {
      expect(url.pathname).toMatch(/getProfile$/)
      return {
        did: 'did:web:creator.example',
        handle: 'creator.example',
        description: 'Photographer | bookings: studio@creator.example',
        followersCount: 32,
      }
    },
    plan,
  )
  expect(result.rows[0]).toMatchObject({ email: 'studio@creator.example', signal: '32 followers' })
})

it('accepts an explicit invitation to book a creator and excludes social addresses', async () => {
  const { creatorContact } = await import('./creator-screen.js')
  for (const text of [
    'Email studio@example.org for bookings',
    'Freelance photographer / Contact: studio@example.org',
    '📧: studio@example.org',
    '💌 studio@example.org',
    'Contact → studio@example.org',
    'Email studio@example.org',
    "I'd be delighted to be contacted at studio@example.org to ask about photography work.",
    'Get in touch studio@example.org',
  ]) {
    expect(creatorContact(text).email).toBe('studio@example.org')
  }
  expect(creatorContact('Mastodon: @art@social.example').email).toBeUndefined()
  expect(creatorContact('Do not get in touch at me@example.org').email).toBeUndefined()
})

it('routes unqualified creator searches across sources and checks local directory identity and contact fields', async () => {
  const { creatorNicheBrief } = await import('./creator-niche.js')
  const { directoryCreator } = await import('./creator-directories.js')
  const plan = creatorNicheBrief('Find photographers with a public email')!
  expect(plan.anyPlatform).toBe(true)
  expect(
    creatorNicheBrief('Find Bluesky photographers with a public email')?.anyPlatform,
  ).toBeUndefined()
  expect(creatorNicheBrief('Find Instagram photographers with a public email')).toBeUndefined()
  const origin = 'https://photo.example'
  const a = {
    id: '12',
    username: 'photo',
    acct: 'photo',
    url: origin + '/@photo',
    display_name: 'Artist',
    followers_count: 12,
    note: '<p>Commercial <b>photographer</b>.</p>',
    fields: [
      { name: 'Email', value: '<a href="mailto:studio@example.org">studio@example.org</a>' },
    ],
  }
  expect(directoryCreator(a, origin, plan)).toMatchObject({
    email: 'studio@example.org',
    source: a.url,
  })
  for (const change of [
    { locked: true },
    { bot: true },
    { discoverable: false },
    { moved: {} },
    { url: 'https://unrelated.example/@photo' },
    { note: 'A fan account for my favorite photographer' },
    { fields: [{ name: 'Mastodon', value: '@photo@social.example' }] },
  ]) {
    expect(directoryCreator({ ...a, ...change }, origin, plan)).toBeUndefined()
  }
})

it('preserves explicit platform and country in creator searches', async () => {
  const { creatorNicheBrief } = await import('./creator-niche.js')
  const { crossPlatformCreators } = await import('./creator-directories.js')
  expect(
    creatorNicheBrief(
      'Find 3 photographers on Bluesky based in the United States with a public email',
    ),
  ).toMatchObject({ us: true, mastodonOnly: false, contact: 'email' })
  expect(
    creatorNicheBrief('Find 3 Mastodon illustrators in the USA with a public email'),
  ).toMatchObject({ us: true, mastodonOnly: true })
  expect(
    creatorNicheBrief('Find 3 photographers in the US or Canada with an email'),
  ).toBeUndefined()
  const plan = creatorNicheBrief('Find 3 illustrators on Mastodon with engagement above 5%')!
  const result = await crossPlatformCreators(plan, AbortSignal.timeout(500))
  expect(result.rows).toEqual([])
  expect(result.criteria.market).toBe('Mastodon')
  expect(result.watchlistReady).toBe(false)
  expect(result.warnings[0]).toContain('does not support')
})

it('allows monitoring a successful creator index search even before its first match', async () => {
  const { creatorNicheBrief, discoverCreators } = await import('./creator-niche.js')
  const plan = creatorNicheBrief('Find 2 illustrators on Bluesky with a public email')!
  const result = await discoverCreators(plan, AbortSignal.timeout(500), async (url) => {
    if (url.pathname.endsWith('searchStarterPacks')) return { starterPacks: [] }
    if (url.pathname.endsWith('searchActors')) return { actors: [] }
    throw Error('Unexpected index call')
  })
  expect(result.rows).toEqual([])
  expect(result.warnings.join(' ')).toContain('Found 0 of 2')
  expect(result.watchlistReady).toBe(true)
})

it('links a developer to an individually owned original project and their explicitly public email', async () => {
  const { developerBrief, githubDevelopers } = await import('./github-developers.js')
  const plan = developerBrief(
    'Find 3 developers who own Rust CLI projects on GitHub with a public email',
  )!
  expect(
    developerBrief('Find 3 developers who own Rust CLI projects on GitHub with a phone'),
  ).toBeUndefined()
  expect(developerBrief('Find 3 owners of C# graphics repositories on GitHub')?.language).toBe('c#')
  const repo = {
    name: 'tool',
    owner: { login: 'octo', id: 1, type: 'User' },
    html_url: 'https://github.com/octo/tool',
    topics: ['cli'],
    language: 'Rust',
    fork: false,
    archived: false,
    disabled: false,
  }
  const calls: string[] = []
  const result = await githubDevelopers(
    plan,
    AbortSignal.timeout(1000),
    async (url) => {
      calls.push(url.pathname)
      if (url.pathname === '/search/repositories')
        return {
          items: [
            { ...repo, fork: true },
            { ...repo, archived: true },
            { ...repo, language: 'Go' },
            { ...repo, topics: ['editor'] },
            { ...repo, owner: { ...repo.owner, type: 'Organization' } },
            repo,
            repo,
            ...['hidden', 'wrong', 'relay'].map((login, i) => ({
              ...repo,
              owner: { id: i + 2, type: 'User', login },
              html_url: 'https://github.com/' + login + '/tool',
            })),
          ],
        }
      const login = url.pathname.split('/').pop()!
      return {
        id: login === 'octo' ? 1 : login === 'relay' ? 4 : 2,
        login,
        type: 'User',
        html_url: 'https://github.com/' + login,
        email:
          login === 'hidden'
            ? null
            : login === 'relay'
              ? 'a@users.noreply.github.com'
              : 'owner@example.org',
      }
    },
    async () => undefined,
  )
  expect(calls).toHaveLength(5)
  expect(result.rows.map((r) => [r.source, r.directory, r.email])).toEqual([
    ['https://github.com/octo', 'https://github.com/octo/tool', 'owner@example.org'],
  ])
  expect(result.watchlistReady).toBe(true)
})

it('requires a matching named package author and checks the package repository before using its contact', async () => {
  const { declaredAuthorContact } = await import('./github-author-contact.js')
  const owner = { name: 'Alice Example', login: 'studio' },
    signal = AbortSignal.timeout(1000)
  const manifest = async () =>
    '[package]\nauthors=["Other Person <other@example.org>", "Alice Example <alice@example.org>"]'
  expect((await declaredAuthorContact(owner, 'demo', 'rust', signal, manifest))?.email).toBe(
    'alice@example.org',
  )
  const py = (link: string) => async (url: URL) =>
    url.hostname === 'pypi.org'
      ? JSON.stringify({
          info: {
            author: owner.name,
            author_email: 'alice@example.org',
            project_urls: { Source: link },
          },
        })
      : undefined
  expect(
    await declaredAuthorContact(
      owner,
      'demo',
      'python',
      signal,
      py('https://github.com/other/demo'),
    ),
  ).toBeUndefined()
  expect(
    (
      await declaredAuthorContact(
        owner,
        'demo',
        'python',
        signal,
        py('https://github.com/studio/demo.git'),
      )
    )?.email,
  ).toBe('alice@example.org')
  expect(
    await declaredAuthorContact(
      owner,
      'demo',
      'rust',
      signal,
      async () => '[package]\nauthors=["Alice Example <1+studio@users.noreply.github.com>"]',
    ),
  ).toBeUndefined()
})

it('reads the requested Lever region and checks posting identity, location and application URL', async () => {
  const { leverBoardBrief, leverOpenings } = await import('./lever-board.js')
  const plan = leverBoardBrief('Find 3 open jobs on https://jobs.eu.lever.co/team in Berlin')!
  expect(
    leverBoardBrief('Find 3 open jobs on https://jobs.lever.co.fake.example/team'),
  ).toBeUndefined()
  const id = '00000000-0000-0000-0000-000000000001',
    hostedUrl = 'https://jobs.eu.lever.co/team/' + id
  const valid = {
    id,
    text: 'Designer',
    hostedUrl,
    applyUrl: hostedUrl + '/apply',
    categories: { location: 'Hamburg', allLocations: ['Hamburg', 'Berlin'] },
  }
  const found = await leverOpenings(plan, AbortSignal.timeout(1000), async (url) => {
    expect(url.origin).toBe('https://api.eu.lever.co')
    expect(url.searchParams.get('location')).toBe('Berlin')
    return [
      { ...valid, text: 42 },
      { ...valid, categories: { location: 'London' } },
      { ...valid, applyUrl: 'https://other.example/' },
      valid,
      valid,
    ]
  })
  expect(found.rows).toHaveLength(1)
  expect(found.rows[0].vacancy?.url).toBe(valid.applyUrl)
  expect(found.watchlistReady).toBe(true)
})

it('uses the published place taxonomy for new industries without dropping qualifiers', () => {
  const plan = placeBrief(
    'Find 4 insurance agencies in Lyon, France with a public email and phone',
  )!
  expect(plan).toMatchObject({
    limit: 4,
    tag: 'overture=insurance_agency',
    city: 'Lyon, France',
    contact: 'both',
  })
  const entry = {
    id: '12345678-1234-1234-1234-123456789abc',
    '@name': 'Example insurance',
    confidence: 0.9,
    taxonomy: JSON.stringify({
      primary: 'insurance_agency',
      hierarchy: ['financial_service', 'insurance_agency'],
    }),
    addresses: '[{"locality":"Lyon"}]',
    phones: '["+33412345678"]',
    emails: '["info@example.org"]',
  }
  expect(overturePlace(entry, plan, 'test')?.name).toBe(entry['@name'])
  expect(overturePlace({ ...entry, emails: '[]' }, plan, 'test')).toBeUndefined()
  expect(
    overturePlace(
      { ...entry, taxonomy: '{"primary":"accountant","hierarchy":["financial_service"]}' },
      plan,
      'test',
    ),
  ).toBeUndefined()
  expect(placeBrief('Find independent insurance agencies in Lyon')).toBeUndefined()
})

it('checks indexed employer pages and rejects conflicting published addresses', async () => {
  const { indexedStaffMailbox } = await import('./product-contacts.js')
  const { publisherReader } = await import('./contact.js')
  const read: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => ({
      status: 200,
      type: 'text/html',
      body:
        url.pathname === '/robots.txt'
          ? ''
          : url.pathname === '/secondary'
            ? 'Bea Stone (bstone@example.org)'
            : 'Bea Stone (bea.stone@example.org)',
    }))
  const deadline = AbortSignal.timeout(1000)
  const offsite = { url: 'https://example.org.unrelated.net/staff' }
  const roster = { url: 'https://staff.example.org/roster' }
  const contact = { url: 'https://example.org/secondary' }
  expect(
    await indexedStaffMailbox('Bea Stone', 'example.org', deadline, async () => [offsite], read),
  ).toBeUndefined()
  expect(
    await indexedStaffMailbox(
      'Bea Stone',
      'example.org',
      deadline,
      async () => [offsite, roster],
      read,
    ),
  ).toEqual({
    email: 'bea.stone@example.org',
    source: roster.url,
  })
  expect(
    await indexedStaffMailbox(
      'Bea Stone',
      'example.org',
      deadline,
      async () => [roster, contact],
      read,
    ),
  ).toBeUndefined()
})

it('continues searching employers while individual work-email lookups are pending', async () => {
  const { sectorStaffBrief, sectorStaff } = await import('./sector-staff.js')
  const plan = sectorStaffBrief(
    'List heads of marketing at healthcare companies in Boston with public work emails',
  )!
  const companies = Array.from({ length: 4 }, (_, i) => ({
    id: 'company-' + i,
    name: 'Company ' + i,
    kind: 'Healthcare',
    market: 'Boston',
    businessWebsite: 'https://employer' + i + '.example',
    address: '',
    source: 'https://directory.example/company/' + i,
    signal: '',
    checked: '',
  }))
  const result = {
    mode: 'web' as const,
    criteria: { market: '', category: '', contact: 'Email' },
    sources: [],
    warnings: [],
    screened: 1,
    rows: companies,
  }
  let release!: () => void
  const slowMailboxes = new Promise<void>((resolve) => {
    release = resolve
  })
  let reachedFourth!: () => void
  const fourthEmployer = new Promise<void>((resolve) => {
    reachedFourth = resolve
  })
  const staff = vi.fn(async ({ address }: { address: string }) => {
    const company = companies.find((item) => item.businessWebsite === address)!
    if (company === companies[3]) reachedFourth()
    return {
      ...result,
      rows: [
        { ...company, id: 'person-' + company.id, name: 'Bea Stone', kind: 'Head of Marketing' },
      ],
    }
  })
  const mailbox = vi.fn(async () => {
    await slowMailboxes
    return undefined
  })
  const deadline = AbortSignal.timeout(1000)
  const run = sectorStaff(plan, deadline, undefined, async () => result, staff, undefined, mailbox)
  try {
    const reached = await Promise.race([
      fourthEmployer.then(() => true),
      run.then(() => false),
      new Promise<boolean>((resolve) =>
        deadline.addEventListener('abort', () => resolve(false), { once: true }),
      ),
    ])
    expect(reached).toBe(true)
    expect(mailbox).toHaveBeenCalledTimes(2)
  } finally {
    release()
    await run
  }
  expect((await run).employerChecks).toMatchObject({ checked: 4, named: 4, mailboxChecks: 4 })
})

it('caps count-based staff briefs and keeps the individual email requirement', async () => {
  const { sectorStaff, sectorStaffBrief } = await import('./sector-staff.js')
  const brief = 'Find me 2 product managers at fintech companies in Toronto'
  const plan = sectorStaffBrief(brief + ' with public work emails')!
  expect(plan).toMatchObject({ limit: 2, role: 'product manager', requireEmail: true })
  expect(sectorStaffBrief(brief.replace('2 product', '51 product'))).toBeUndefined()
  const company = {
    id: 'employer',
    name: 'One',
    kind: 'Fintech',
    market: 'Toronto',
    address: '',
    source: 'https://registry.example/company',
    businessWebsite: 'https://example.org',
    checked: '',
    signal: '',
  }
  const result = {
    mode: 'web' as const,
    criteria: { market: '', category: '', contact: 'Any' },
    rows: [company],
    sources: [],
    warnings: [],
    screened: 1,
  }
  const people = [
    { ...company, name: 'Ari Lane', id: '1' },
    { ...company, name: 'Bea Stone', id: '2', email: 'bea.stone@example.org' },
    { ...company, name: 'Pat Reed', id: '3', email: 'pat.reed@example.org' },
    { ...company, name: 'Dana Cole', id: '4', email: 'dana.cole@example.org' },
  ].map((row) => ({ ...row, kind: 'Product Manager' }))
  const lookup = async () => undefined
  const run = (limit: number) =>
    sectorStaff(
      { ...plan, limit },
      AbortSignal.timeout(1000),
      undefined,
      async () => result,
      async () => ({ ...result, rows: people }),
      async () => [],
      lookup,
    )
  const satisfied = await run(2)
  expect(satisfied.requested).toBe(2)
  expect(satisfied.rows.map((row) => row.name)).toEqual(['Bea Stone', 'Pat Reed'])
  expect(satisfied.warnings).toEqual([])
  const partial = await run(5)
  expect(partial.rows).toHaveLength(3)
  expect(partial.warnings).toContain('Found 3 of 5 requested contacts.')
})
