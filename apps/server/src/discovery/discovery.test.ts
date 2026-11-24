import { describe, it, expect } from 'vitest'
import { checkClinic } from './contact.js'
import { publicUrl, type ReadPage } from './public-page.js'
import { scan, supportedPilot } from './live-search.js'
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
