import { attributedEmail, publisherReader } from './contact.js'
import { publicUrl } from './public-page.js'

function employerLink(link: string, domain: string) {
  try {
    let url = publicUrl(link)
    if (url.hostname === 'edge.prnewswire.com' && url.pathname === '/c/link/')
      url = publicUrl(url.searchParams.get('u') || '')
    return url.hostname.replace(/^www\./, '') === domain
  } catch {
    return false
  }
}

export async function companyReleases(
  domain: string,
  signal: AbortSignal,
  reader = publisherReader,
  name?: string,
) {
  const search = new URL('https://www.prnewswire.com/search/news/')
  const brand = domain.split('.')[0]
  search.searchParams.set('keyword', name || brand)
  const read = reader(search, signal)
  const index = await read(search)
  const paths = [
    ...new Set(index.links.filter((link) => /^\/news-releases\/[^/?#]+-\d+\.html$/.test(link))),
  ]
  return readWireReleases(domain, paths, read, name)
}

async function readWireReleases(
  domain: string,
  paths: string[],
  read: ReturnType<typeof publisherReader>,
  name?: string,
) {
  const brand = domain.split('.')[0]
  const pages = await Promise.allSettled(
    paths.slice(0, 3).map((path) => read(new URL(path, 'https://www.prnewswire.com'))),
  )
  if (pages.length && pages.every((p) => p.status === 'rejected'))
    throw Error('Press releases unavailable')
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '')
  const releases = pages.flatMap((result) => {
    if (result.status !== 'fulfilled') return []
    const page = result.value
    if (!page.links.some((link) => employerLink(link, domain))) return []
    const issuer = page.text.match(
      /News provided by (.{1,100}?) (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2}, \d{4}/i,
    )?.[1]
    if (
      !issuer ||
      normalize(issuer.replace(/(?:,?\s+(?:Inc\.?|LLC|Ltd\.?|Corporation))$/i, '')) !==
        normalize(brand)
    )
      return []
    const meta = page.metadata.find(
      (m): m is { headline: string; datePublished: string } =>
        !!m &&
        typeof m === 'object' &&
        'headline' in m &&
        typeof m.headline === 'string' &&
        'datePublished' in m &&
        typeof m.datePublished === 'string',
    )
    if (!meta?.headline.trim()) return []
    const age = Date.now() - Date.parse(meta.datePublished)
    if (!Number.isFinite(age) || age < 0 || age > 365 * 86400000) return []
    const escaped = name?.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const contact = escaped
      ? new RegExp(
          '(?:media|press) contacts?\\s*[:–-]?\\s*' + escaped + '(?=[\\s,:;]|$)(.{0,120})',
          'i',
        ).exec(page.text)
      : undefined
    if (name && !contact) return []
    const adjacent = contact?.[1].match(/^[\s,:;–-]*([\w.%+-]+@[\w.-]+\.[a-z]{2,})\b/i)?.[1]
    const email =
      adjacent && name && adjacent.toLowerCase().endsWith('@' + domain)
        ? attributedEmail(name, adjacent)
        : undefined
    return [
      {
        url: page.url.href,
        title: meta.headline,
        description:
          meta.datePublished.slice(0, 10) +
          ' · ' +
          issuer +
          (name ? ' · Media contact: ' + name : ''),
        date: meta.datePublished,
        email,
      },
    ]
  })
  return releases.sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
}

export async function employerAnnouncements(
  domain: string,
  signal: AbortSignal,
  reader = publisherReader,
) {
  const site = publicUrl('https://' + domain)
  const read = reader(site, signal)
  const home = await read(site)
  type Page = typeof home
  function localPaths(page: Page) {
    const paths = new Set<string>()
    for (const link of page.links) {
      try {
        const url = publicUrl(link, page.url)
        if (url.origin === page.url.origin && !url.search && !url.hash) paths.add(url.pathname)
      } catch {
        /* Unusable article link. */
      }
    }
    return [...paths]
  }
  const homePaths = localPaths(home)
  const indexes = homePaths.filter((p) =>
    /\/(?:newsroom|press|news|press-releases|blog)\/?$/i.test(p),
  )
  indexes.sort((a, b) => Number(a.includes('/blog')) - Number(b.includes('/blog')))
  const pages = await Promise.allSettled(indexes.slice(0, 3).map((p) => read(new URL(p, home.url))))
  const paths = new Set(homePaths)
  const wirePaths = new Set<string>()
  for (const result of pages) {
    if (result.status !== 'fulfilled') continue
    for (const path of localPaths(result.value)) paths.add(path)
    for (const link of result.value.links) {
      try {
        const url = publicUrl(link, result.value.url)
        if (
          url.origin === 'https://www.prnewswire.com' &&
          /^\/news-releases\/[^/]+-\d+\.html$/.test(url.pathname)
        )
          wirePaths.add(url.pathname)
      } catch {
        /* Skip non-web links. */
      }
    }
  }
  const event =
    /(?:^|[-\s])(?:announc(?:es|ing|ement)|launch(?:es|ing)?|introduc(?:es|ing)|partner(?:s|ship)|raises|acqui(?:res|sition)|funding)(?:[-\s,:]|$)/i
  const brand = domain.split('.')[0]
  const candidates = [...paths].filter(
    (p) =>
      /\/(?:newsroom|news|press|press-releases|blog)\/.+/.test(p) &&
      event.test(p.split('/').pop() || ''),
  )
  const [linked, articles] = await Promise.all([
    readWireReleases(
      domain,
      [...wirePaths],
      reader(new URL('https://www.prnewswire.com'), signal),
    ).catch(() => []),
    Promise.allSettled(candidates.slice(0, 5).map((p) => read(new URL(p, home.url)))),
  ])
  const official = articles
    .flatMap((result) => {
      if (result.status !== 'fulfilled') return []
      const page = result.value
      for (const entry of page.metadata) {
        if (
          !entry ||
          typeof entry !== 'object' ||
          !('@type' in entry) ||
          !['Article', 'BlogPosting', 'NewsArticle'].includes(String(entry['@type'])) ||
          !('headline' in entry) ||
          typeof entry.headline !== 'string' ||
          !('datePublished' in entry) ||
          typeof entry.datePublished !== 'string'
        )
          continue
        const age = Date.now() - Date.parse(entry.datePublished)
        if (!Number.isFinite(age) || age < 0 || age > 365 * 86400000) continue
        if (!(page.url.pathname + ' ' + entry.headline).toLowerCase().includes(brand)) continue
        return [
          {
            url: page.url.href,
            title: entry.headline.replace(/&#39;/g, "'").replace(/&amp;/g, '&'),
            date: entry.datePublished,
            description: entry.datePublished.slice(0, 10) + ' · ' + domain,
          },
        ]
      }
      return []
    })
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
  return [...official, ...linked].sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
}
