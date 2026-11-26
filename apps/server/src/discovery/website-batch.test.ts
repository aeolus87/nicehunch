import { expect, it } from 'vitest'
import { qualify } from './website-batch.js'
const tags = { phone: '(02) 9876 5432', email: 'hello@example.org' }
const hits = ['dentist.com.au', 'healthengine.com.au'].map((host) => ({
  url: 'https://' + host + '/example',
  title: 'Harbour Dental',
  description: 'Harbour Dental in Ryde',
}))
it('requires both public contact channels and independent presence evidence', () => {
  expect(qualify('Harbour Dental', 'Ryde', tags, hits)).toMatchObject({
    email: tags.email,
    phone: tags.phone,
  })
  expect(qualify('Harbour Dental', 'Ryde', { phone: tags.phone }, hits)).not.toHaveProperty('email')
  expect(qualify('Harbour Dental', 'Ryde', tags, hits.slice(0, 1))).not.toHaveProperty('email')
  expect(
    qualify('Harbour Dental', 'Ryde', tags, [
      ...hits,
      { ...hits[0], url: 'https://harbour.example' },
    ]),
  ).not.toHaveProperty('email')
})
it('requires the same profile URL in the directory record and the matching local search result', () => {
  const profile = 'https://www.facebook.com/HarbourDental/'
  const found = [...hits, { ...hits[0], url: profile }]
  expect(qualify('Harbour Dental', 'Ryde', tags, found).profiles).toEqual([])
  expect(
    qualify(
      'Harbour Dental',
      'Ryde',
      { ...tags, 'contact:facebook': profile },
      found,
    ).profiles?.map((p) => p.url),
  ).toEqual([profile])
})
it('finds a renamed first-party practice by phone and street before approving a lead', async () => {
  const { verifyClinic } = await import('./website-batch.js')
  const queries: string[] = []
  const r = await verifyClinic(
    'Harbour Dental Surgery',
    'Ryde',
    { ...tags, 'addr:housenumber': '12', 'addr:street': 'Victoria Road' },
    AbortSignal.timeout(1000),
    async (q) => {
      queries.push(q)
      return q.includes('"')
        ? [
            {
              title: 'Harbour Dentistry',
              url: 'https://harbour.example/contact',
              description: '12 Victoria Rd, Ryde. +61 2 9876 5432',
            },
          ]
        : hits
    },
  )
  expect(queries).toHaveLength(3)
  expect(r.presence).toBe('Possible practice website')
})

it('checks the published full street address from a social-listed place', async () => {
  const { verifyClinic } = await import('./website-batch.js')
  const queries: string[] = []
  const result = await verifyClinic(
    'Harbour Dental Surgery',
    'Ryde',
    { 'addr:full': '12 Victoria Road', website: 'https://instagram.com/harbourdental' },
    AbortSignal.timeout(1000),
    async (query) => {
      queries.push(query)
      return query.includes('"12 Victoria Road"')
        ? [
            {
              title: 'Harbour Dentistry',
              url: 'https://harbour.example/contact',
              description: '12 Victoria Rd, Ryde',
            },
          ]
        : hits
    },
  )
  expect(queries.some((query) => query.includes('"12 Victoria Road"'))).toBe(true)
  expect(result.presence).toBe('Possible practice website')
})

it('requires independent local evidence for a Melbourne plumber and rejects a discovered business site', async () => {
  const { verifyDirectorySite } = await import('./website-batch.js')
  const name = 'Example Plumbing',
    description = 'Example Plumbing in Melbourne'
  const directory = { title: name, description, url: 'https://www.yellowpages.com.au/example' }
  const check = (hits: (typeof directory)[]) =>
    verifyDirectorySite(
      name,
      'Melbourne',
      'Plumbers',
      {},
      new AbortController().signal,
      async () => hits,
    )
  expect((await check([directory, { ...directory, url: directory.url + '-2' }])).reason).toBe(
    'Insufficient independent evidence',
  )
  expect(
    (await check([directory, { ...directory, url: 'https://www.truelocal.com.au/example' }]))
      .reason,
  ).toBe('No standalone site found')
  expect(
    (await check([directory, { ...directory, url: 'https://example-plumbing.example' }])).reason,
  ).toBe('Possible business website')
})

it('uses only a local practice listing and an explicit website field as exclusion evidence', async () => {
  const { listedProfiles, listedPracticeSite } = await import('./clinic-listing.js')
  const profile =
    '<a class="p_profile" city="PARRAMATTA" state="NSW" href="https://www.dentist.com.au/dentist-detail/a">Example Dental</a>'
  expect(listedProfiles(profile, 'Hurstville')).toEqual([])
  expect(listedProfiles(profile, 'Parramatta')).toHaveLength(1)
  const site = (url: string) => '<a logger_field="schurl" data="' + url + '"></a>'
  expect(listedPracticeSite('<a href="https://example.org">Advert</a>')).toBeUndefined()
  expect(listedPracticeSite(site('https://facebook.com/example'))).toBeUndefined()
  expect(listedPracticeSite(site('http://www.practice.com.au/'))).toBe(
    'https://www.practice.com.au/',
  )
})

it('keeps a discovered site when the other reverse lookup fails and defers incomplete positives', async () => {
  const { verifyClinic } = await import('./website-batch.js')
  const run = (site: boolean) =>
    verifyClinic(
      'Harbour Dental',
      'Ryde',
      { ...tags, 'addr:housenumber': '12', 'addr:street': 'Victoria Road' },
      AbortSignal.timeout(1000),
      async (q) => {
        if (q.includes('Victoria Road') || !q.includes('"')) throw Error('unavailable')
        return site && q.includes('"') ? [{ ...hits[0], url: 'https://harbour.example/' }] : hits
      },
    )
  expect((await run(true)).presence).toBe('Possible practice website')
  expect(await run(false)).toEqual({ presence: 'Website lookup unavailable' })
})

it('requires public contact corroboration when a social website comes from a bulk index', () => {
  expect(qualify('Harbour Dental', 'Ryde', tags, hits, false)).not.toHaveProperty('email')
  const publicContacts = hits.map((hit) => ({
    ...hit,
    description: hit.description + ' ' + tags.email + ' ' + tags.phone,
  }))
  expect(qualify('Harbour Dental', 'Ryde', tags, publicContacts, false)).toMatchObject({
    email: tags.email,
    phone: '0298765432',
  })
})
it('accepts Facebook and Instagram website profiles but excludes social badges, other platforms and mixed website records', async () => {
  const { listedSocial } = await import('./social-target.js')
  expect(listedSocial({ website: 'http://m.facebook.com/profile.php?id=123456789' })).toMatchObject(
    { platform: 'Facebook' },
  )
  expect(listedSocial({ website: 'instagram.com/harbourdental' })).toMatchObject({
    platform: 'Instagram',
  })
  for (const fields of [
    { facebook: 'https://facebook.com/harbourdental' },
    { website: 'https://linkedin.com/company/clinic' },
    { website: 'https://instagram.com/harbour', url: 'https://harbour.example.org' },
    { website: 'https://facebook.com/sharer.php?u=foo' },
  ] as Record<string, string>[])
    expect(listedSocial(fields)).toBeFalsy()
})

it('accepts either published contact for Find me while retaining the site evidence requirement', () => {
  for (const contact of [{ email: 'info@example.org' }, { phone: '(02) 9876 5432' }] as Record<
    string,
    string
  >[]) {
    expect(qualify('Harbour Dental', 'Ryde', contact, hits, true, 'either')).toMatchObject({
      ...contact,
      presence: 'No standalone site found',
    })
    expect(
      qualify('Harbour Dental', 'Ryde', contact, hits.slice(0, 1), true, 'either').presence,
    ).toBe('Insufficient independent evidence')
  }
  expect(qualify('Harbour Dental', 'Ryde', {}, hits, true, 'either').presence).toBe(
    'Missing public email and phone',
  )
})

it('rules out a listed standalone site even when another website field points to social media', async () => {
  const { verifyClinic } = await import('./website-batch.js')
  const result = await verifyClinic(
    'Harbour Dental',
    'Ryde',
    {
      website: 'https://www.facebook.com/HarbourDental/',
      'contact:website': 'https://harbour.example/',
      phone: tags.phone,
    },
    AbortSignal.timeout(100),
    async () => {
      throw Error('unexpected lookup')
    },
    true,
    'either',
  )
  expect(result).toEqual({ presence: 'Listed website' })
})

it('avoids external lookups for an unnamed practice while keeping named practices eligible', async () => {
  const { verifyClinic } = await import('./website-batch.js')
  let calls = 0
  const search = async () => {
    calls++
    return hits
  }
  for (const label of ['Dental Surgery', 'Dental Surgeon', 'General Dental Practice'])
    expect(
      (await verifyClinic(label, 'Ryde', tags, AbortSignal.timeout(100), search, true, 'either'))
        .presence,
    ).toBe('Ambiguous clinic identity')
  expect(calls).toBe(0)
  expect(
    (
      await verifyClinic(
        'Harbour Dental',
        'Ryde',
        tags,
        AbortSignal.timeout(100),
        search,
        true,
        'either',
      )
    ).phone,
  ).toBe(tags.phone)
})

it('resolves relative search redirects to their publisher on the HTML search host', async () => {
  const { parseSearchResults } = await import('./website-batch.js')
  const html =
    '<a class="result__a" href="http://[">Malformed</a>' +
    '<a class="result__a" href="/l/?uddg=https%3A%2F%2Fpublisher.example%2Fteam">Team</a>' +
    '<a class="result__a" href="https://second.example/contact">Contact</a>'
  expect(
    parseSearchResults(html, new URL('https://html.duckduckgo.com/html/')).map((h) => h.url),
  ).toEqual(['https://publisher.example/team', 'https://second.example/contact'])
})

it('recovers eligible dental listings from partial map tiles when the city index fails', async () => {
  const { mapSocialCandidates } = await import('./social-target.js')
  const result = await mapSocialCandidates(
    new AbortController().signal,
    async (url): Promise<import('./directory.js').Element[]> => {
      if (!url.searchParams.get('bbox')?.startsWith('151.')) throw Error('Unavailable')
      return [
        {
          type: 'node',
          id: 1,
          tags: { name: 'Dental', amenity: 'dentist', 'contact:phone': '0212345678' },
        },
        { type: 'node', id: 2, tags: { name: 'Cafe', amenity: 'cafe', phone: '0212345678' } },
        {
          type: 'node',
          id: 3,
          tags: {
            name: 'Own site',
            healthcare: 'dentist',
            website: 'https://example.org',
            phone: '0212345678',
          },
        },
      ]
    },
  )
  expect(result.candidates.map((c) => c.name)).toEqual(['Dental'])
  expect(result.warnings).toEqual([
    'Partial Sydney map coverage: Chatswood, Sydney CBD, Bondi Junction',
  ])
})
