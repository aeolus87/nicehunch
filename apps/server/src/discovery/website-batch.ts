import { directories, socials, onDomain, directoryWebsite } from './clinic-listing.js'
import { socialAccount } from '@briefavane/core'
import { parse, type DefaultTreeAdapterMap } from 'parse5'
import { elements, type Element } from './directory.js'
import { limited } from './public-page.js'
import { fetchApproved } from './fetch-approved.js'
import type { Lead } from '../leads/lead.model.js'

// Town centres outside the three areas in the original Sydney pilot.
const areas = [
  ['Campsie', 151.1034, -33.9107],
  ['Bankstown', 151.0338, -33.9172],
  ['Cabramatta', 150.9365, -33.8953],
  ['Eastwood', 151.0804, -33.7919],
  ['Burwood', 151.1034, -33.8775],
  ['Hurstville', 151.1014, -33.9667],
  ['Parramatta', 151.0033, -33.8151],
  ['Strathfield', 151.0932, -33.8721],
  ['Auburn', 151.0321, -33.8493],
  ['Ryde', 151.1056, -33.8131],
  ['Blacktown', 150.906, -33.7704],
  ['Liverpool', 150.923, -33.922],
] as const
const normalized = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const emailRx = /\b[\w.+%-]+@[\w.-]+\.[a-z]{2,}\b/i
const phoneRx = /(?:\+61[\s().-]*|\(?\b0)[23478](?:[\s().-]*\d){8}\b/
type Node = DefaultTreeAdapterMap['node']
function textOf(n: Node): string {
  return 'value' in n ? n.value : 'childNodes' in n ? n.childNodes.map(textOf).join('') : ''
}
type Hit = { title: string; url: string; description: string }
export async function lookup(query: string, signal: AbortSignal, region: 'AU' | 'ALL' = 'AU') {
  const apiKey = process.env.BRIEFAVANE_BRAVE_SEARCH_KEY
  if (apiKey) {
    const endpoint = new URL('https://api.search.brave.com/res/v1/web/search')
    endpoint.search = new URLSearchParams({
      q: query,
      country: region,
      search_lang: 'en',
      count: '10',
    }).toString()
    const response = await fetch(endpoint, {
      signal,
      redirect: 'error',
      headers: { Accept: 'application/json', 'X-Subscription-Token': apiKey },
    })
    if (!response.ok) throw Error('Search unavailable')
    const data = JSON.parse(await limited(response, 1000000)) as { web?: { results?: Hit[] } }
    return (data.web?.results ?? []).filter(
      (h) =>
        typeof h.title === 'string' &&
        typeof h.description === 'string' &&
        /^https?:\/\//i.test(h.url),
    )
  }
  const url = new URL('https://html.duckduckgo.com/html/')
  url.search = new URLSearchParams({
    q: query,
    ...(region === 'AU' ? { kl: 'au-en' } : {}),
  }).toString()
  const response = await fetchApproved(url, 1000000, signal)
  if (!response.ok) throw Error('Search unavailable')
  const html = await limited(response, 1000000)
  return parseSearchResults(html, url)
}
export function parseSearchResults(html: string, url: URL) {
  const hits: Hit[] = []
  let current: Hit | undefined
  function visit(node: Node) {
    if ('tagName' in node && node.tagName === 'a') {
      const attr = (name: string) => node.attrs.find((a) => a.name === name)?.value ?? ''
      const classes = attr('class').split(/\s+/)
      if (classes.includes('result__a')) {
        current = undefined
        try {
          const link = new URL(attr('href'), url)
          const isSearchHost = onDomain(link.hostname, ['duckduckgo.com'])
          const dest = isSearchHost ? link.searchParams.get('uddg') : link.href
          if (dest && /^https?:\/\//i.test(dest)) {
            current = { url: dest, title: textOf(node).trim(), description: '' }
            hits.push(current)
          }
        } catch {
          // Ignore a malformed result while retaining other publishers on the page.
        }
      } else if (classes.includes('result__snippet') && current)
        current.description = textOf(node).trim()
    }
    if ('childNodes' in node) node.childNodes.forEach(visit)
  }
  visit(parse(html))
  if (!hits.length && !html.includes('result--no-result')) throw Error('Search results unavailable')
  return hits
}
const localPhone = (s: string) => s.replace(/\D/g, '').replace(/^61/, '0')
const streetText = (s: string) =>
  s
    .toLowerCase()
    .replace(/\bstreet\b/g, 'st')
    .replace(/\broad\b/g, 'rd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
const streetRx =
  /\b\d+(?:[-/]\d+)?\s+(?:[A-Za-z]+\s+){1,3}(?:Street|Road|St|Rd|Avenue|Ave|Drive|Dr)\b/i
function streetOf(tags: Record<string, string>) {
  return tags['addr:housenumber'] && tags['addr:street']
    ? tags['addr:housenumber'] + ' ' + tags['addr:street']
    : tags['addr:full']?.trim() || ''
}
export async function verifyDirectorySite(
  name: string,
  market: string,
  target: string,
  tags: Record<string, string>,
  signal: AbortSignal,
  search = lookup,
) {
  const networks = [
    ...socials,
    'linkedin.com',
    'yelp.com',
    'yelp.com.au',
    'yell.com',
    'tripadvisor.com',
    'tripadvisor.com.au',
    'yellowpages.ph',
    'facebook.com',
    'truelocal.com.au',
    ...directories,
  ]
  function directory(url: string) {
    try {
      return onDomain(
        new URL(/^https?:/.test(url) ? url : 'https://' + url).hostname
          .toLowerCase()
          .replace(/^www\./, ''),
        networks,
      )
    } catch {
      return false
    }
  }
  for (const key of ['website', 'contact:website', 'url'])
    if (tags[key] && !directory(tags[key])) return { reason: 'Listed website', source: tags[key] }
  const suburb = tags['addr:suburb'] || market
  const query = '"' + name + '" ' + suburb + ' ' + market + ' ' + target
  const phone = tags.phone || tags['contact:phone'],
    street = streetOf(tags)
  const hits = [
    ...(await search(query, signal)),
    ...(await search(
      '"' + name + '" ' + (street || phone || market) + ' official website',
      signal,
    )),
  ]
  const independent = new Set<string>(),
    sources: string[] = []
  for (const hit of hits) {
    const body = streetText(hit.title + ' ' + hit.description)
    if (!(' ' + body + ' ').includes(' ' + streetText(name) + ' ')) continue
    if (!directory(hit.url)) return { reason: 'Possible business website', source: hit.url }
    if (
      ![suburb, market, street]
        .filter(Boolean)
        .some((v) => (' ' + body + ' ').includes(' ' + streetText(v!) + ' ')) &&
      !(phone && hit.description.replace(/\D/g, '').includes(phone.replace(/\D/g, '')))
    )
      continue
    const host = new URL(hit.url).hostname.replace(/^www\./, '')
    independent.add(networks.find((d) => onDomain(host, [d])) ?? host)
    sources.push(hit.url)
  }
  return independent.size >= 2
    ? { reason: 'No standalone site found', source: sources[0] }
    : { reason: 'Insufficient independent evidence', source: sources[0] }
}
function hasListedSite(tags: Record<string, string>) {
  return [tags.website, tags['contact:website'], tags.url].some((value) => {
    const host = value
      ?.trim()
      .replace(/^(?:https?:\/\/)?(?:www\.)?/i, '')
      .split(/[/?#]/)[0]
      .toLowerCase()
    return !!host && !onDomain(host, [...socials, ...directories])
  })
}
function ambiguousClinicName(name: string) {
  return (
    /^(?:(?:family|general|local) )?(?:dental (?:surgery|surgeon|clinic|practice|centre|center)|dentist|dental)$/i.test(
      name.trim().replace(/\s+/g, ' '),
    ) || !normalized(name).replace(/dentalsurgery|dentalclinic|dentist|dental/g, '')
  )
}
export const clinicCheckMs = 20000
export async function verifyClinic(
  name: string,
  suburb: string,
  tags: Record<string, string>,
  signal: AbortSignal,
  search = lookup,
  trustContacts = true,
  contactRule: 'both' | 'either' = 'both',
): Promise<ReturnType<typeof qualify>> {
  if (hasListedSite(tags)) return { presence: 'Listed website' }
  if (ambiguousClinicName(name)) return { presence: 'Ambiguous clinic identity' }
  const base = name + ' ' + suburb + ' NSW dentist'
  let incomplete = false
  async function searchFor(query: string) {
    try {
      signal.throwIfAborted()
      return await search(query, signal)
    } catch {
      incomplete = true
      return []
    }
  }
  // Both providers share the clinic deadline. Slow directory responses must
  // not consume the time available for the independent search.
  const [hits, listed] = await Promise.all([
    searchFor(base),
    search === lookup && !process.env.BRIEFAVANE_BRAVE_SEARCH_KEY
      ? directoryWebsite(name, suburb, signal).catch(() => undefined)
      : undefined,
  ])
  if (listed) return { presence: listed.presence, source: listed.source }

  const initial = qualify(name, suburb, tags, hits, trustContacts, contactRule)
  if (initial.presence === 'Possible practice website') return initial
  // A reverse lookup may use a directory's contact details as search terms. They
  // become evidence only if qualification independently corroborates them.
  const matchesListing = (h: Hit) => {
    try {
      return (
        onDomain(new URL(h.url).hostname, directories) &&
        normalized(h.title).includes(normalized(name)) &&
        normalized(h.title + ' ' + h.description).includes(normalized(suburb))
      )
    } catch {
      return false
    }
  }
  if (!streetOf(tags) && !tags.phone && !tags['contact:phone'] && !hits.some(matchesListing)) {
    hits.push(
      ...(await searchFor(
        name + ' ' + suburb + ' NSW Australia dentist address phone site:dentist.com.au',
      )),
    )
  }
  const listing = hits.find(matchesListing)
  const phone = tags.phone || tags['contact:phone'] || listing?.description.match(phoneRx)?.[0]
  const street = streetOf(tags) || listing?.description.match(streetRx)?.[0]
  const anchors = [
    phone ? '"' + localPhone(phone) + '" ' + suburb + ' NSW dentist' : '',
    street ? '"' + street + '" ' + suburb + ' NSW ' + name : '',
  ].filter(Boolean)
  const queries = anchors.length
    ? anchors
    : initial.email
      ? [base + ' official website contact']
      : []
  const followups = await Promise.all(queries.map(searchFor))
  const combined = qualify(
    name,
    suburb,
    tags,
    [...hits, ...followups.flat()],
    trustContacts,
    contactRule,
  )
  if (incomplete && combined.presence !== 'Possible practice website')
    return { presence: 'Website lookup unavailable' }
  return combined
}
export function qualify(
  name: string,
  suburb: string,
  tags: Record<string, string>,
  hits: Hit[],
  trustContacts = true,
  contactRule: 'both' | 'either' = 'both',
) {
  const evidence = new Set<string>()
  const sources = new Set<string>()
  const profiles = new Map<string, NonNullable<ReturnType<typeof socialAccount>>>()
  const listed = new Set(
    Object.entries(tags)
      .filter(([k]) =>
        [
          'website',
          'url',
          'contact:website',
          'contact:facebook',
          'contact:instagram',
          'facebook',
          'instagram',
        ].includes(k),
      )
      .map(([, v]) => socialAccount(v)?.url),
  )
  let social = false
  const contacts = new Map<string, Set<string>>()
  function corroborated(value: string | undefined, host: string) {
    if (!value) return
    const providers = contacts.get(value) ?? new Set<string>()
    providers.add(host)
    contacts.set(value, providers)
    return providers.size >= 2 ? value : undefined
  }
  if (ambiguousClinicName(name)) return { presence: 'Ambiguous clinic identity' }
  let phone = trustContacts
    ? (tags.phone || tags['contact:phone'] || '').match(phoneRx)?.[0]
    : undefined
  let email = trustContacts
    ? (tags.email || tags['contact:email'] || '').match(emailRx)?.[0]
    : undefined
  for (const hit of hits) {
    const body = normalized(hit.title + ' ' + hit.description)
    const exact = body.includes(normalized(name))
    const anchorPhone = tags.phone || tags['contact:phone']
    const phones = hit.description.match(new RegExp(phoneRx.source, 'g')) ?? []
    const phoneMatch =
      !!anchorPhone && phones.some((p) => localPhone(p) === localPhone(anchorPhone))
    const street = streetOf(tags)
    const addressMatch =
      !!street && (' ' + streetText(hit.description) + ' ').includes(' ' + streetText(street) + ' ')
    const words = name.toLowerCase().match(/[a-z]+/g) ?? []
    const brand = words.filter(
      (w) =>
        w.length > 2 &&
        ![
          'dental',
          'dentist',
          'surgery',
          'clinic',
          'surgeon',
          'care',
          'family',
          suburb.toLowerCase(),
        ].includes(w),
    )
    const variant =
      brand.length > 0 && brand.every((w) => streetText(hit.title).split(' ').includes(w))
    if (!exact && !(variant && (phoneMatch || addressMatch))) continue
    const host = new URL(hit.url).hostname.toLowerCase().replace(/^www\./, '')
    if (!onDomain(host, [...directories, ...socials]))
      return { presence: 'Possible practice website', source: hit.url }
    if (!body.includes(normalized(suburb)) && !phoneMatch) continue
    const provider = [...directories, ...socials].find((domain) => onDomain(host, [domain]))!
    evidence.add(provider)
    sources.add(hit.url)
    social ||= onDomain(host, socials)
    if (
      normalized(hit.title).includes(normalized(name)) ||
      (variant && (phoneMatch || addressMatch))
    ) {
      const account = socialAccount(hit.url)
      if (account && listed.has(account.url)) profiles.set(account.url, account)
      const candidatePhone = hit.description
        .match(phoneRx)?.[0]
        .replace(/\D/g, '')
        .replace(/^61/, '0')
      phone ??= corroborated(candidatePhone, provider)
      email ??= corroborated(hit.description.match(emailRx)?.[0].toLowerCase(), provider)
    }
  }
  if (evidence.size < 2) return { presence: 'Insufficient independent evidence' }
  if (contactRule === 'both' ? !email || !phone : !email && !phone)
    return {
      presence:
        !email && !phone
          ? 'Missing public email and phone'
          : !email
            ? 'Missing public email'
            : 'Missing public phone',
    }
  return {
    presence: social ? 'Social profile found' : 'No standalone site found',
    phone,
    email,
    sources: [...sources],
    profiles: [...profiles.values()],
  }
}
export type RetryClinic = { id: string; suburb: string; name: string }
export function nextSuburbs(cursor: number) {
  return Array.from({ length: 4 }, (_, i) => areas[(cursor + i) % areas.length][0])
}
export async function freshBatch(
  cursor: number,
  seen: Set<string>,
  retries?: RetryClinic[],
  contactRule: 'both' | 'either' = 'both',
) {
  const checked = new Date().toISOString()
  const rows: Lead[] = [],
    reviews: { id: string; suburb: string; name: string; presence: string; source: string }[] = [],
    ids: string[] = [],
    completed: string[] = [],
    failed: string[] = []
  const signal = AbortSignal.timeout(110000)
  async function check(record: Element, suburb: string) {
    const t = record.tags
    if (!t?.name || (t.amenity !== 'dentist' && t.healthcare !== 'dentist')) return
    const id = 'live-osm-' + record.type + '-' + record.id
    if (seen.has(id)) return
    seen.add(id)
    const source = 'https://www.openstreetmap.org/' + record.type + '/' + record.id
    let presence = 'Missing public email or phone',
      reviewSource = source
    if (hasListedSite(t)) presence = 'Listed website'
    else {
      try {
        const result = await verifyClinic(
          t.name,
          suburb,
          t,
          AbortSignal.any([signal, AbortSignal.timeout(clinicCheckMs)]),
          lookup,
          true,
          contactRule,
        )
        presence = result.presence
        reviewSource = result.source || source
        if (result.phone || result.email)
          rows.push({
            id,
            name: t.name,
            market: 'Sydney, AU',
            kind: 'Dental clinic',
            address: [t['addr:housenumber'], t['addr:street'], suburb].filter(Boolean).join(' '),
            websitePresence: result.presence,
            phone: result.phone,
            email: result.email,
            source,
            directory: source,
            socials: result.profiles?.map(({ platform, url }) => ({
              platform,
              url,
              source,
              checked,
            })),
            checked,
            signal:
              presence +
              '. Contacts are published on the map record or corroborated across matching listings. Sources checked: ' +
              result.sources?.join(', '),
          })
      } catch {
        presence = 'Website lookup unavailable'
      }
    }
    if (
      presence !== 'Website lookup unavailable' &&
      presence !== 'Insufficient independent evidence'
    )
      ids.push(id)
    reviews.push({ id, suburb, name: t.name, presence, source: reviewSource })
  }
  if (retries) {
    for (const clinic of retries) {
      const match = /^live-osm-(node|way|relation)-(\d+)$/.exec(clinic.id)
      if (!match) throw Error('Invalid clinic record')
      if (seen.has(clinic.id)) {
        reviews.push({
          ...clinic,
          presence: 'Previously seen or duplicate contact',
          source: 'https://www.openstreetmap.org/' + match[1] + '/' + match[2],
        })
        continue
      }
      try {
        const records = await elements(
          new URL('https://api.openstreetmap.org/api/0.6/' + match[1] + '/' + match[2] + '.json'),
          AbortSignal.any([signal, AbortSignal.timeout(12000)]),
        )
        const record = records.find((r) => r.type === match[1] && String(r.id) === match[2])
        if (
          !record?.tags?.name ||
          (record.tags.amenity !== 'dentist' && record.tags.healthcare !== 'dentist')
        )
          throw Error('Clinic record unavailable')
        await check(record, clinic.suburb)
      } catch {
        reviews.push({
          ...clinic,
          presence: 'Website lookup unavailable',
          source: 'https://www.openstreetmap.org/' + match[1] + '/' + match[2],
        })
      }
    }
  } else {
    for (let offset = 0; offset < 4; offset++) {
      const [suburb, x, y] = areas[(cursor + offset) % areas.length]
      const url = new URL('https://api.openstreetmap.org/api/0.6/map.json')
      url.searchParams.set(
        'bbox',
        [x - 0.006, y - 0.004, x + 0.006, y + 0.004].map((n) => n.toFixed(4)).join(','),
      )
      let records: Element[]
      try {
        records = await elements(url, AbortSignal.any([signal, AbortSignal.timeout(12000)]))
        completed.push(suburb)
      } catch {
        failed.push(suburb)
        continue
      }
      const clinics = records.filter(
        (record) =>
          record.tags?.name &&
          (record.tags.amenity === 'dentist' || record.tags.healthcare === 'dentist'),
      )
      for (let i = 0; i < clinics.length; i += 3)
        await Promise.all(clinics.slice(i, i + 3).map((record) => check(record, suburb)))
    }
  }
  if (!retries && !completed.length)
    throw Object.assign(Error('Sydney directory unavailable. Please retry.'), { statusCode: 503 })
  return {
    rows,
    reviews,
    ids,
    cursor: retries ? cursor : (cursor + 4) % areas.length,
    checked,
    scope: (retries ? [...new Set(retries.map((r) => r.suburb))] : completed).join(', '),
    failed,
  }
}
