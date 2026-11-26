import { describe, it, expect } from 'vitest'
import { checkClinic } from './contact.js'
import { publicUrl, type ReadPage } from './public-page.js'
import { qualifyResults, scan, supportedPilot } from './live-search.js'
const response = (body: string, type = 'text/html') => ({ body, type, status: 200 })
describe('live dental pilot', () => {
  it('takes published email from an identity-matched clinic contact page', async () => {
    const read: ReadPage = async (url) =>
      url.pathname === '/robots.txt'
        ? response('User-agent: *\nDisallow: /admin', 'text/plain')
        : url.pathname === '/contact'
          ? response('<a href="mailto:reception@harbour.example.au">Email</a>')
          : response('<h1>Harbour Dental</h1><a href="/contact">Contact</a>')
    const proof = await checkClinic(
      'Harbour Dental',
      'https://harbour.example.au',
      AbortSignal.timeout(1000),
      read,
    )
    expect(proof).toEqual({
      email: 'reception@harbour.example.au',
      source: 'https://harbour.example.au/contact',
    })
    expect(
      await checkClinic(
        'Other Clinic',
        'https://harbour.example.au',
        AbortSignal.timeout(1000),
        read,
      ),
    ).toBeNull()
  })
  it('finds the requested branch mailbox after a different same-domain mailbox', async () => {
    const read: ReadPage = async (url) =>
      url.pathname === '/robots.txt'
        ? response('', 'text/plain')
        : url.pathname === '/contact'
          ? response('<a href="mailto:branch@harbour.example.au">Branch</a>')
          : response(
              '<h1>Harbour Dental</h1>main@harbour.example.au <a href="/contact">Contact</a>',
            )
    const check = (email: string) =>
      checkClinic(
        'Harbour Dental',
        'https://harbour.example.au',
        AbortSignal.timeout(1000),
        read,
        email,
      )
    expect(await check('BRANCH@harbour.example.au')).toMatchObject({
      email: 'branch@harbour.example.au',
      source: 'https://harbour.example.au/contact',
    })
    expect(await check('other@harbour.example.au')).toBeNull()
  })
  it('keeps unrelated or misspelled mailto domains out of live leads', async () => {
    const read: ReadPage = async (url) =>
      url.pathname === '/robots.txt'
        ? response('', 'text/plain')
        : response('<h1>Harbour Dental</h1><a href="mailto:hello@harbur.example.au">Reception</a>')
    expect(
      await checkClinic(
        'Harbour Dental',
        'https://harbour.example.au',
        AbortSignal.timeout(1000),
        read,
      ),
    ).toBeNull()
  })
  it('honours publisher exclusion and refuses unsupported site URLs', async () => {
    let calls = 0
    const read: ReadPage = async () => {
      calls++
      return response('User-agent: *\nDisallow: /')
    }
    await expect(
      checkClinic('Example', 'https://example.org', AbortSignal.timeout(1000), read),
    ).rejects.toThrow('Robots')
    expect(calls).toBe(1)
    expect(() => publicUrl('file:///etc/hosts')).toThrow()
    expect(() => publicUrl('https://localhost')).toThrow()
  })
  it('qualifies a requested service only from a clinic-owned service listing', async () => {
    const paths = [
      '/dental-implants/',
      '/blog/dental-implants/',
      'https://other.example/services/dental-implants/',
    ]
    const candidates = paths.map((_, i) => ({
      id: String(i),
      name: 'Sydney Dental',
      address: '',
      directory: 'test',
      site: 'https://clinic' + i + '.example.au',
    }))
    const data = await scan(
      async () => ({ scope: 'fixture', candidates }),
      async (name, site, signal) => {
        const i = candidates.findIndex((c) => c.site === site)
        return checkClinic(name, site, signal, async (url) =>
          url.pathname === '/robots.txt'
            ? response('', 'text/plain')
            : response(
                '<h1>Sydney Dental</h1><a href="' +
                  paths[i] +
                  '"><span>Dental implants</span></a> Email reception@' +
                  url.hostname,
              ),
        )
      },
    )
    const prompt = 'Find 3 dental clinics in Sydney that offer implants with a public email'
    expect(supportedPilot(prompt)).toBe(true)
    expect(supportedPilot(prompt + ' and skip chains')).toBe(false)
    const result = qualifyResults(data, prompt, false)
    expect(result.requested).toBe(3)
    expect(result.rows.map((row) => row.implantSource)).toEqual([candidates[0].site + '/'])
    expect(qualifyResults(data, 'Sydney dentists with email', true).rows).toHaveLength(3)
  })
  it.each([
    ['Dental Implants', '/dental-implants-chatswood-nsw/'],
    ['Advanced Dental Implant Solutions', '/advanced-dental-implant-solutions'],
  ])('recognizes a first-party service listing labelled %s', async (label, href) => {
    const read: ReadPage = async (url) =>
      url.pathname === '/robots.txt'
        ? response('', 'text/plain')
        : response(
            '<h1>Harbour Dental</h1><a href="' +
              href +
              '"><span>' +
              label +
              '</span></a> reception@harbour.example.au',
          )
    const proof = await checkClinic(
      'Harbour Dental',
      'https://harbour.example.au',
      AbortSignal.timeout(1000),
      read,
    )
    expect(proof?.implantSource).toBe('https://harbour.example.au/')
  })
  it('counts incomplete checks and deduplicates published inboxes', async () => {
    const candidates = ['one', 'two', 'three', 'four'].map((id) => ({
      id,
      name: id,
      address: '',
      site: 'https://' + id + '.example.au',
      directory: 'https://www.openstreetmap.org/node/1',
    }))
    const r = await scan(
      async () => ({ scope: 'test', candidates }),
      async (name, site) => {
        if (name === 'three') throw Error('Unavailable')
        return name === 'four' ? null : { email: 'hello@example.au', source: site }
      },
    )
    expect([r.screened, r.attempted, r.unavailable, r.rows.length]).toEqual([4, 4, 1, 1])
    expect(supportedPilot('Find 20 dental clinics in Sydney with a public email')).toBe(true)
    expect(supportedPilot('Find Sydney dentists with email hiring now')).toBe(false)
  })
})

it('keeps only matching business profile links from the identified clinic website', async () => {
  const links = [
    'https://instagram.com/harbour.dental/?utm_source=web',
    'https://instagram.com/otherclinic',
    'https://instagram.com.evil.example/harbour.dental',
    'https://facebook.com/sharer.php',
    'https://linkedin.com/in/harbourdental',
  ]
  const result = await checkClinic(
    'Harbour Dental',
    'https://harbour.example.au',
    AbortSignal.timeout(1000),
    async (url) =>
      url.pathname === '/robots.txt'
        ? response('', 'text/plain')
        : response(
            '<h1>Harbour Dental</h1> info@harbour.example.au ' +
              links.map((h) => '<a href="' + h + '">Social</a>').join(''),
          ),
  )
  expect(result?.socials).toEqual([
    {
      platform: 'Instagram',
      url: 'https://www.instagram.com/harbour.dental/',
      source: 'https://harbour.example.au/',
      checked: expect.any(String),
    },
  ])
})

it('uses a matching public listing to recover a missing website before verifying a published inbox', async () => {
  const c = {
    id: 'test-recovery',
    name: 'Example Clinic',
    suburb: 'Parramatta',
    address: '',
    directory: 'https://www.openstreetmap.org/node/123',
  }
  const site = 'https://clinic.example.org/'
  const result = await scan(
    async () => ({ scope: 'test', candidates: [c] }),
    async (name, url) => ({ email: 'hello@clinic.example.org', source: url }),
    async () => ({
      site,
      presence: 'Listed website',
      source: 'https://www.dentist.com.au/dentist-detail/example',
    }),
  )
  expect(result).toMatchObject({
    recoveredWebsites: 1,
    missingWebsites: 0,
    attempted: 1,
    rows: [{ id: c.id, source: site }],
  })
})

it('requires an unambiguous published telephone on the evidence page for an email-and-phone brief', async () => {
  const candidates = ['one', 'two'].map((id) => ({
    id,
    name: 'Harbour Dental',
    site: 'https://' + id + '.example.au',
    directory: 'test',
    address: '',
  }))
  const data = await scan(
    async () => ({ scope: 'fixture', candidates }),
    async (name, site, signal) =>
      checkClinic(name, site, signal, async (url) =>
        url.pathname === '/robots.txt'
          ? response('', 'text/plain')
          : response(
              '<h1>Harbour Dental</h1> info@' +
                url.hostname +
                ' <a href="tel:+61298765432">Call</a>' +
                (url.hostname.startsWith('two.')
                  ? '<a href="tel:0298761000">Other branch</a>'
                  : ''),
            ),
      ),
  )
  const brief = 'Find Sydney dental clinics with public email and phone'
  expect(supportedPilot(brief)).toBe(true)
  expect(qualifyResults(data, brief, false).rows.map((r) => r.phone)).toEqual(['0298765432'])
  expect(qualifyResults(data, 'Sydney dentists with email', false).rows).toHaveLength(2)
})

it('uses redirected canonical robots policies and enforces exclusions before reading HTML', async () => {
  const { publisherReader } = await import('./contact.js')
  const site = new URL('https://www.office.example/')
  const calls: string[] = []
  const read: ReadPage = async (url) => {
    calls.push(url.href)
    if (url.href === site.origin + '/robots.txt')
      return { ...response(''), status: 308, location: 'https://office.example/robots.txt' }
    if (url.pathname === '/robots.txt')
      return response('User-agent: *\nDisallow: /private', 'text/plain')
    if (url.hostname.startsWith('www.'))
      return { ...response(''), status: 308, location: 'https://office.example/' }
    return response('<h1>Office</h1>')
  }
  const page = publisherReader(site, AbortSignal.timeout(500), read)
  expect((await page(site)).text).toContain('Office')
  await expect(page(new URL('/private', site))).rejects.toThrow('Robots exclusion')
  expect(calls.filter((c) => c === 'https://office.example/robots.txt')).toHaveLength(1)
  expect(calls.some((c) => c.endsWith('/private'))).toBe(false)
})

it('follows an employer move only when its homepage and crawl policy permanently agree', async () => {
  const { publisherReader } = await import('./contact.js')
  const old = new URL('https://old.example')
  const next = new URL('https://new.example')
  async function scenario(status: number, landing: URL, policy: string) {
    const visited: string[] = []
    const read = publisherReader(
      old,
      AbortSignal.timeout(500),
      async (url) => {
        visited.push(url.href)
        if (url.origin === old.origin)
          return {
            status: url.pathname === '/robots.txt' ? 301 : status,
            location:
              url.pathname === '/robots.txt' ? new URL('/robots.txt', next).href : landing.href,
            type: 'text/plain',
            body: '',
          }
        return {
          status: 200,
          type: 'text/html',
          body: url.pathname === '/robots.txt' ? policy : 'Employer',
        }
      },
      true,
    )
    const page = await read(old).catch(() => undefined)
    return { page, visited }
  }
  expect((await scenario(308, next, '')).page?.url.href).toBe(next.href)
  expect((await scenario(302, next, '')).visited).not.toContain(next.href)
  const other = new URL('https://other.example')
  expect((await scenario(301, other, '')).visited).not.toContain(other.href)
  expect((await scenario(301, next, 'User-agent: *\nDisallow: /')).visited).not.toContain(old.href)
})
