import { freightCategories } from './freight-categories.js'
import { createHash } from 'node:crypto'
import { publisherReader } from './contact.js'
import type { Lead } from '../leads/lead.model.js'

// Markets published by the freight network. Office availability is checked live.
const markets = new Set(
  'afghanistan armeni australia austria azerbaijan bahrain bangladesh belgium benin bosna-herzegovina brazil bulgaria cambodia canada chile china colombia costa-rica croatia czech-republic denmark dominican-republic ecuador egypt el-salvador finland france georgia germany greece guatemala honduras hong-kong hungary india indonesia ireland israel italy ivory-coast japan jordan kazakhstan kenya korea kyrgyzstan madagascar malaysia maldives mali mauritania mauritius mexico morocco myanmar nepal netherlands new-zealand nicaragua niger nigeria norway oman pakistan panama paraguay peru philippines poland portugal romania saudi-arabia serbia singapore slovakia slovenia south-africa spain sri-lanka sweden switzerland taiwan tajikistan thailand tunisia turkey turkmenistan u-a-e united-kingdom united-states uzbekistan vietnam'.split(
    ' ',
  ),
)

export function freightPhoneBrief(prompt: string) {
  const brief =
    /^(?:find (?:me )?)?(?:the |a )?(?:direct |work |business )?phone number for (?:an? |the )?(sales director|financial director|development director|branch manager|operations manager|office manager) at (?:an? |the )?(?:logistics|freight forwarding) company(?: in ([a-z -]+?))?[.!?]?$/i.exec(
      prompt.trim(),
    )
  if (!brief) return
  const market = brief[2]?.trim()
  if (market && !markets.has(market.toLowerCase().replaceAll(' ', '-'))) return
  return { role: brief[1].toLowerCase(), market }
}

export async function freightPhones(
  { role, market }: NonNullable<ReturnType<typeof freightPhoneBrief>>,
  signal: AbortSignal,
  reader = publisherReader,
  useSecondaryDirectory = process.env.BRIEFAVANE_SECONDARY_FREIGHT_DIRECTORY === '1',
) {
  const index = new URL('https://www.airtiger.com/office-locator/')
  const read = reader(index, signal)
  const rows: Lead[] = [],
    warnings: string[] = []
  let screened = 0
  let pagesMentioningRole = 0,
    staffEntries = 0,
    roleEntries = 0
  function collect(page: Awaited<ReturnType<typeof read>>) {
    screened++
    if (page.text.toLowerCase().includes(role)) pagesMentioningRole++
    staffEntries += page.staff.length
    for (const p of page.staff) {
      if (p.role.split(',')[0].trim().toLowerCase() !== role) continue
      roleEntries++
      if (!p.phone || rows.some((r) => r.phone === p.phone)) continue
      rows.push({
        id:
          'freight-' +
          createHash('sha256')
            .update(page.url.href + '|' + p.name)
            .digest('hex')
            .slice(0, 24),
        name: p.name,
        kind: p.role,
        source: page.url.href,
        market: market || '',
        address: '',
        email: p.email,
        phone: p.phone,
        signal: 'Phone listed alongside the named person and role in a freight directory.',
        checked: new Date().toISOString(),
      })
    }
  }
  try {
    const ordered: string[] = []
    if (market) {
      ordered.push(index.pathname + market.toLowerCase().replaceAll(' ', '-') + '/')
    } else {
      const offices = await read(index)
      const paths = new Set<string>()
      for (const link of offices.links) {
        try {
          const url = new URL(link, index)
          if (url.origin === index.origin && /^\/office-locator\/[a-z-]+\/$/.test(url.pathname))
            paths.add(url.pathname)
        } catch {
          /* Skip non-directory links. */
        }
      }
      const known = '/office-locator/poland/'
      if (paths.delete(known)) ordered.push(known)
      ordered.push(...paths)
    }
    for (const path of ordered.slice(0, 12)) {
      if (signal.aborted || rows.length) break
      const page = await read(new URL(path, index)).catch(() => undefined)
      if (!page || page.url.pathname !== path) {
        if (market) warnings.push('Requested country directory unavailable.')
        continue
      }
      collect(page)
    }
  } catch {
    warnings.push('Freight office directory unavailable.')
  }
  const country = market?.toLowerCase()
  const category = country && freightCategories[country]
  if (useSecondaryDirectory && !rows.length && country && category && !signal.aborted) {
    const listing = new URL('https://forwarderdata.com/companies.html?cat_id=' + category)
    const fetchPage = reader(listing, signal)
    try {
      const result = await fetchPage(listing)
      if (result.url.href !== listing.href) throw Error('Country listing redirected')
      const prefix = '/company/' + country.replaceAll(' ', '-') + '/'
      const candidates = [
        ...new Set(
          result.links.flatMap((href) => {
            try {
              return [new URL(href, listing).href]
            } catch {
              return []
            }
          }),
        ),
      ]
        .filter((link) => {
          const url = new URL(link)
          return (
            url.origin === listing.origin &&
            url.pathname.startsWith(prefix) &&
            url.pathname.endsWith('.html')
          )
        })
        .slice(0, 8)
      for (let i = 0; i < candidates.length && !signal.aborted && !rows.length; i += 2) {
        const pages = await Promise.all(
          candidates.slice(i, i + 2).map(async (link) => {
            const page = await fetchPage(new URL(link)).catch(() => undefined)
            return page?.url.href === link ? page : undefined
          }),
        )
        for (const page of pages) if (page) collect(page)
      }
    } catch {
      warnings.push('Secondary freight country directory unavailable.')
    }
  }
  if (!rows.length)
    warnings.push('No named staff with the requested title and a listed direct number recovered.')
  return {
    mode: 'web' as const,
    criteria: { market: market || '', category: role, contact: 'Phone' },
    rows,
    screened,
    directoryChecks: { pagesMentioningRole, staffEntries, roleEntries, withPhone: rows.length },
    sources: rows.map((r) => ({ title: r.name, url: r.source, description: r.kind })),
    warnings,
  }
}
