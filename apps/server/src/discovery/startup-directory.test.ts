import { describe, expect, it } from 'vitest'
import { startupBrief, searchStartups } from './startup-directory.js'

const company = {
  id: 1,
  name: 'Seed',
  host: 'seed.example',
  source: 'https://example.org/seed',
  industry: 'Fintech',
  subindustry: 'Payments',
  tags: ['Payments'],
  location: 'London, UK',
  regions: ['Europe'],
  active: true,
  hiring: true,
  description: 'Merchant settlement',
  product: '',
}

describe('startup discovery', () => {
  it('ranks shared products, excludes the seed, inactive companies and unrelated tags, and merges hosts', async () => {
    const peer = { ...company, id: 2, name: 'Peer', host: 'peer.example' }
    const load = async () => [
      company,
      peer,
      { ...peer, id: 3 },
      { ...peer, host: 'other.example', name: 'Alpha', description: 'Deposit insurance' },
      { ...peer, host: 'inactive.example', active: false },
      {
        ...peer,
        host: 'nomatch.example',
        tags: ['Accounting'],
        description: 'Accounting workflow software',
      },
    ]
    const result = await searchStartups(startupBrief('Find 5 companies like seed.example')!, load)
    expect(result.rows.map((row) => row.name)).toEqual(['Peer'])
    expect(result.rows[0].organizationSource).toBe(company.source)
    expect(
      (await searchStartups({ seed: 'unlisted.example', limit: 5, hiring: false }, load)).rows,
    ).toEqual([])
  })
  it('requires directory sector, exact location and hiring flag together', async () => {
    const plan = startupBrief('Find 10 YC fintech companies in London that are hiring')!
    const result = await searchStartups(
      plan,
      async () => [
        company,
        { ...company, host: 'x.example', location: 'East London, ZA' },
        { ...company, host: 'y.example', hiring: false },
        { ...company, host: 'z.example', industry: 'Health' },
      ],
      undefined,
      async () => ({ title: 'Engineer', location: 'UK', url: 'https://example.org/jobs/1' }),
    )
    expect(result.rows.map((row) => row.name)).toEqual(['Seed'])
    expect(startupBrief('Find 10 YC companies in London with verified email')).toBeUndefined()
  })
})

it('returns only companies with the requested published channels and keeps both sources', async () => {
  const plan = startupBrief('Find 1 YC fintech company in London with a public email or phone')
  expect(plan?.contact).toBe('either')
  const result = await searchStartups(
    plan!,
    async () => [company, { ...company, id: 2, name: 'Another', host: 'other.example' }],
    async (host, rule) => {
      expect(rule).toBe('either')
      return host === company.host
        ? { email: undefined, phone: '+442345678910', source: 'https://seed.example/contact' }
        : undefined
    },
  )
  expect(result.rows).toHaveLength(1)
  expect(result.rows[0]).toMatchObject({
    name: 'Seed',
    source: 'https://seed.example/contact',
    directory: company.source,
  })
})

it('filters unrelated domains and restricted-purpose mailboxes before qualifying a business', async () => {
  const { businessContact } = await import('./business-contact.js')
  const reader = () => async (url: URL) => ({
    url,
    text: 'legal@firm.example buyers@elsewhere.example',
    links:
      url.pathname === '/' ? ['/contact'] : ['mailto:hello@firm.example', 'tel:+44 1234567890'],
    staff: [],
    metadata: [],
    implantLinks: [],
  })
  const found = await businessContact('firm.example', 'both', new AbortController().signal, reader)
  expect(found).toEqual({
    email: 'hello@firm.example',
    phone: '+441234567890',
    source: 'https://firm.example/contact',
  })
})

it('checks the product before spending time on a contact, even when a weak peer has identical tags', async () => {
  const seed = {
    ...company,
    description: 'Infrastructure for the web',
    product: 'Lets shops accept payments online.',
    tags: ['SaaS'],
    subindustry: 'Fintech',
  }
  const distractor = {
    ...seed,
    id: 2,
    name: 'Booking',
    host: 'booking.example',
    description: 'Hotel reservation software',
    product: 'Hotels sometimes struggle to collect payments.',
    subindustry: 'Fintech -> Payments',
  }
  const peer = {
    ...seed,
    id: 3,
    name: 'Gateway',
    host: 'gateway.example',
    description: 'Payment gateway for local merchants',
    product: '',
    tags: ['Local commerce'],
  }
  const queried: string[] = []
  const result = await searchStartups(
    startupBrief('Find 5 companies like seed.example with email')!,
    async () => [seed, distractor, peer],
    async (host) => {
      queried.push(host)
      return { email: 'sales@' + host, phone: undefined, source: 'https://' + host }
    },
  )
  expect(queried).toEqual(['gateway.example'])
  expect(result.rows.map((row) => row.name)).toEqual(['Gateway'])
})

it('rejects a stale directory product when the business website describes a different offering', async () => {
  const { businessContact } = await import('./business-contact.js')
  const reader = () => async (url: URL) => ({
    url,
    text: 'Set up a shop and sell your products.',
    links: ['mailto:sales@shop.example'],
    staff: [],
    metadata: [],
    implantLinks: [],
  })
  expect(
    await businessContact('shop.example', 'email', new AbortController().signal, reader, /devops/i),
  ).toBeUndefined()
})

it('requires a listing owned by the company and matches the job location independently of the office', async () => {
  const { listedVacancy } = await import('./startup-vacancy.js')
  const company = new URL('https://www.ycombinator.com/companies/acme')
  const job = {
    companyUrl: company.pathname,
    url: company.pathname + '/jobs/123-engineer',
    title: 'Engineer',
    location: 'Lagos / Remote (NG)',
    applyUrl: 'https://account.ycombinator.com/',
  }
  const board = (jobs: unknown[]) =>
    "<div data-page='" +
    JSON.stringify({
      props: {
        company: { slug: 'acme' },
        jobPostings: jobs,
        relatedJobs: [{ ...job, location: 'London' }],
      },
    }) +
    "'></div>"
  const html = board([
    job,
    { ...job, isIncomplete: true, location: 'London' },
    { ...job, location: 'London', companyUrl: '/companies/other' },
    { ...job, location: 'London', url: 'https://outside.example/companies/acme/jobs/123' },
  ])
  expect(listedVacancy(html, company)?.location).toContain('Lagos')
  expect(listedVacancy(html, company, 'London')).toBeUndefined()
  expect(
    listedVacancy(board([{ ...job, location: 'Paris or London' }]), company, 'London')?.url,
  ).toBe(company.href + '/jobs/123-engineer')
  expect(
    startupBrief(
      'Find 10 YC fintech companies in London that are hiring in Paris with a public email',
    ),
  ).toMatchObject({ location: 'London', jobLocation: 'Paris', contact: 'email', hiring: true })
})

it('refilters one recent job board across cities and reports unreadable boards separately', async () => {
  const { checkVacancy } = await import('./startup-vacancy.js')
  const path = '/companies/fixture-board'
  const source = 'https://www.ycombinator.com' + path
  const postings = ['London', 'Paris'].map((location) => ({
    location,
    title: 'Engineer',
    url: path + '/jobs/123-engineer',
    applyUrl: '/apply',
    companyUrl: path,
  }))
  const state = JSON.stringify({
    props: { company: { slug: 'fixture-board' }, jobPostings: postings },
  })
  let requests = 0
  const request = async () => {
    requests++
    return new Response("<div data-page='" + state + "'></div>")
  }
  for (const city of ['London', 'Paris', 'Manchester']) {
    expect((await checkVacancy(source, city, AbortSignal.timeout(500), request))?.location).toBe(
      city === 'Manchester' ? undefined : city,
    )
  }
  expect(requests).toBe(1)
  const result = await searchStartups(
    { limit: 5, hiring: true },
    async () => [company],
    undefined,
    async () => {
      throw Error('Unavailable')
    },
  )
  expect(result.warnings.join(' ')).toContain('Hiring status is unknown')
})

it('combines country and inclusive directory headcount without accepting missing or neighboring values', async () => {
  const plan = startupBrief('Find 50 YC fintech companies in US with 51 to 200 employees')!
  const data = [undefined, 50, 51, 200, 201].map((teamSize, i) => ({
    ...company,
    host: 'c' + i + '.example',
    name: 'Company ' + i,
    regions: ['United States of America'],
    teamSize,
  }))
  const result = await searchStartups(plan, async () => [
    ...data,
    { ...data[2], host: 'canada.example', regions: ['Canada'] },
  ])
  expect(result.rows.map((r) => r.name)).toEqual(['Company 2', 'Company 3'])
  expect(startupBrief('Find YC fintech companies in US with 200 to 51 employees')).toBeUndefined()
})

it('requires an employer-matched funding record before contact enrichment', async () => {
  const plan = startupBrief(
    'Find 10 fintech companies in London whose latest funding round was Series A with a public email',
  )!
  const firms = ['Matched', 'Later', 'Unknown'].map((name, i) => ({
    ...company,
    id: i + 1,
    name,
    host: name.toLowerCase() + '.example',
  }))
  const attempted: string[] = []
  const result = await searchStartups(
    plan,
    async () => firms,
    async (site) => {
      attempted.push(site)
      return {
        email: 'hello@matched.example',
        source: 'https://matched.example/contact',
        phone: undefined,
      }
    },
    undefined,
    async (name) =>
      name === 'Unknown'
        ? undefined
        : {
            round: name === 'Matched' ? 'Series A' : 'Series B',
            source: 'https://directory.example/' + name,
          },
  )
  expect(attempted).toEqual(['matched.example'])
  expect(result.rows.map((r) => [r.name, r.funding?.round])).toEqual([['Matched', 'Series A']])
})

it('combines channels across pages on an explicitly supplied company domain', async () => {
  const { domainContacts, domainContactBrief } = await import('./domain-contacts.js')
  const plan = domainContactBrief(
    'Find a business phone and email for firm.example and www.firm.example',
  )!
  expect(plan).toEqual({ rule: 'both', domains: ['firm.example'] })
  expect(domainContactBrief('Find a public email for firm.example with no website')).toBeUndefined()
  const reader = () => async (url: URL) => ({
    url,
    text: '',
    staff: [],
    implantLinks: [],
    links: url.pathname === '/' ? ['mailto:hello@firm.example', '/contact'] : [],
    metadata:
      url.pathname === '/'
        ? []
        : [
            { '@type': 'Organization', url: 'https://other.example', telephone: '+19999999999' },
            {
              '@type': 'Organization',
              url: 'https://firm.example',
              contactPoint: [
                { contactType: 'security', telephone: '+18888888888' },
                { contactType: 'sales', telephone: '+1 (212) 555-0100' },
              ],
            },
          ],
  })
  const result = await domainContacts(plan, AbortSignal.timeout(500), reader)
  expect(result.rows).toMatchObject([
    {
      email: 'hello@firm.example',
      phone: '+12125550100',
      source: 'https://firm.example/',
      phoneSource: 'https://firm.example/contact',
    },
  ])
  expect(result.sources.map((s) => s.url)).toEqual([
    'https://firm.example/',
    'https://firm.example/contact',
  ])
})

it('uses a different business mailbox domain only when the official terms confirm the homepage link', async () => {
  const { businessContact } = await import('./business-contact.js')
  async function lookup(address: string) {
    return businessContact(
      'firm.example',
      'email',
      AbortSignal.timeout(500),
      () => async (url) => ({
        url,
        links: url.pathname === '/' ? ['mailto:hi@other.example', '/terms'] : [],
        staff: [],
        metadata: [],
        implantLinks: [],
        text:
          url.pathname === '/terms' ? 'Contact Us Firm Incorporated Email Address: ' + address : '',
      }),
    )
  }
  expect((await lookup('hi@other.example'))?.source).toBe('https://firm.example/terms')
  expect(await lookup('hi@unrelated.example')).toBeUndefined()
})

it('requires an employer download guide, matching store website and labeled support mailbox', async () => {
  const { appSupportContact } = await import('./app-support.js')
  async function find(guideHost: string, storeHost: string, mail: string) {
    const reader = () => async (url: URL) => ({
      url,
      text: 'App support expand_more public Website phone Phone number +1 212 555 0100 email Support email help@firm.example shield Privacy Policy About the developer',
      links:
        url.hostname === 'play.google.com'
          ? ['https://' + storeHost, 'mailto:' + mail]
          : ['https://play.google.com/store/apps/details?id=firm.android'],
      staff: [],
      implantLinks: [],
      metadata: [],
    })
    return appSupportContact(
      'Firm',
      'https://firm.example',
      'both',
      AbortSignal.timeout(500),
      async () => [{ url: 'https://' + guideHost + '/download' }],
      reader,
    )
  }
  expect(await find('docs.firm.example', 'www.firm.example', 'help@firm.example')).toMatchObject({
    email: 'help@firm.example',
    phone: '+12125550100',
    guide: 'https://docs.firm.example/download',
  })
  expect(
    await find('firm.example.other.example', 'firm.example', 'help@firm.example'),
  ).toBeUndefined()
  expect(await find('firm.example', 'other.example', 'help@firm.example')).toBeUndefined()
  expect(await find('firm.example', 'firm.example', 'other@firm.example')).toBeUndefined()
})

it('returns the requested company social platform and skips personal profiles and share links', async () => {
  const { domainContacts, domainContactBrief } = await import('./domain-contacts.js')
  const plan = domainContactBrief('Find LinkedIn company pages for firm.example, no-match.example')!
  const reader = () => async (url: URL) => ({
    url,
    text: '',
    staff: [],
    implantLinks: [],
    links: [
      'https://www.linkedin.com/in/staff',
      'https://www.linkedin.com/sharing/share-offsite/?url=test',
      'https://www.linkedin.com/company/advertiser/',
    ],
    identityLinks:
      url.hostname === 'firm.example'
        ? ['https://www.linkedin.com/company/firm-group/', 'https://www.instagram.com/firmgroup/']
        : [],
    metadata: [],
  })
  const result = await domainContacts(plan, AbortSignal.timeout(500), reader)
  expect(result.rows.map((row) => [row.name, row.socials?.map((p) => p.url)])).toEqual([
    ['firm.example', ['https://www.linkedin.com/company/firm-group/']],
  ])
  expect(result.screened).toBe(2)
  expect(
    domainContactBrief('Find LinkedIn company pages for firm.example with 100 employees'),
  ).toBeUndefined()
})

it('keeps conflicting company handles unresolved and accepts an explicitly labeled footer account', async () => {
  const { domainContacts, domainContactBrief } = await import('./domain-contacts.js')
  const { publisherReader } = await import('./contact.js')
  const reader: typeof publisherReader = (site, signal) =>
    publisherReader(site, signal, async (url) => ({
      status: 200,
      type: 'text/html',
      body:
        url.pathname === '/robots.txt'
          ? ''
          : url.hostname === 'many.example'
            ? '<a rel="me" href="https://www.linkedin.com/company/first/">First</a><a rel="me" href="https://www.linkedin.com/company/second/">Second</a>'
            : '<footer><a href="https://uk.linkedin.com/company/brand-global" aria-label="LinkedIn"></a></footer>',
    }))
  const response = await domainContacts(
    domainContactBrief('Find LinkedIn pages for many.example and one.example')!,
    AbortSignal.timeout(500),
    reader,
  )
  expect(response.rows.map((row) => [row.name, row.socials?.[0].url])).toEqual([
    ['one.example', 'https://www.linkedin.com/company/brand-global/'],
  ])
  expect(response.warnings).toEqual([
    'many.example lists conflicting company profiles for the same platform.',
  ])
})

it('checks role, city and employer ownership for each YC job before adding an employer', async () => {
  const { cityVacancies } = await import('./startup-vacancy.js')
  const base = {
    title: 'Machine Learning Engineer',
    companyName: 'Example',
    location: 'London, GB',
    companyUrl: '/companies/example',
    url: '/companies/example/jobs/123-engineer',
    isIncomplete: false,
    applyUrl: '/apply',
  }
  const response = await cityVacancies(
    'London',
    /machine learning engineer/i,
    /\bLondon\b/i,
    AbortSignal.timeout(500),
    async (url) => {
      expect(url.pathname).toBe('/jobs/location/london')
      const state = JSON.stringify({
        component: 'WaasJobListingsPage',
        props: {
          sidebarLinks: [['Software Engineer', 'https://elsewhere.example/jobs']],
          jobPostings: [
            { ...base, location: 'Berlin' },
            { ...base, title: 'Product Designer' },
            { ...base, url: '/companies/other/jobs/123-engineer' },
            { ...base, isIncomplete: true },
            base,
          ],
        },
      })
      return new Response("<div data-page='" + state + "'></div>")
    },
  )
  expect(response.partial).toBe(false)
  expect(response.rows.map((r) => [r.name, r.url])).toEqual([
    ['Example', 'https://www.ycombinator.com/companies/example/jobs/123-engineer'],
  ])
})
