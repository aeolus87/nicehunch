import { meetsContact, normalizeContactWords } from '@briefavane/core'
import { directories, socials, onDomain } from './clinic-listing.js'
import { publicUrl } from './public-page.js'
import { mailRouting, type MailRouting } from './mail-routing.js'
import { businessContact } from './business-contact.js'
import { overturePlaces, supportsOvertureCategory } from './overture-places.js'
import { elements, type Element } from './directory.js'
import { fetchApproved } from './fetch-approved.js'
import { limited } from './public-page.js'
import type { Lead } from '../leads/lead.model.js'

// Published Overture Places taxonomy, 2026-10-21.0: https://docs.overturemaps.org/guides/places/taxonomy-explorer/
import categoryLabels from './overture-category-labels.json' with { type: 'json' }

const placeKey = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()

const taxonomyByName = new Map<string, { tag: string; label: string }>()
for (const [id, label] of Object.entries(categoryLabels)) {
  const category = { tag: 'overture=' + id, label }
  const name = label.toLowerCase()
  taxonomyByName.set(name, category)
  const plural = /[^aeiou]y$/.test(name)
    ? name.slice(0, -1) + 'ies'
    : /(?:s|ch|sh|x|z)$/.test(name)
      ? name + 'es'
      : name + 's'
  taxonomyByName.set(plural, category)
}
const categories = [
  { pattern: /^opticians?$/i, tag: 'shop=optician', label: 'Optician' },
  { pattern: /^(?:caf[eé]s?|coffee shops?)$/i, tag: 'amenity=cafe', label: 'Café' },
  { pattern: /^restaurants?$/i, tag: 'amenity=restaurant', label: 'Restaurant' },
  { pattern: /^(?:dentists?|dental clinics?)$/i, tag: 'amenity=dentist', label: 'Dental clinic' },
  { pattern: /^hotels?$/i, tag: 'tourism=hotel', label: 'Hotel' },
  { pattern: /^plumbers?$/i, tag: 'craft=plumber', label: 'Plumber' },
  { pattern: /^pharmacies$|^pharmacy$/i, tag: 'amenity=pharmacy', label: 'Pharmacy' },
  { pattern: /^(?:hairdressers?|hair salons?)$/i, tag: 'shop=hairdresser', label: 'Hairdresser' },
  { pattern: /^baker(?:y|ies)$/i, tag: 'shop=bakery', label: 'Bakery' },
  { pattern: /^bookshops?$|^bookstores?$/i, tag: 'shop=books', label: 'Bookshop' },
]
// Publisher language is independent of the language used in the customer's brief.
const publisherOfferings: Record<string, RegExp> = {
  'amenity=cafe': /caf[eéè]|coffee|espresso|kaffee|koffie|kahvila|kawiarnia|喫茶|咖啡|카페/i,
  'amenity=restaurant':
    /restaurant|ristorante|restaurante|gastst[aä]tte|bistro|食堂|餐厅|レストラン/i,
  'amenity=dentist': /dent(?:al|ist|aire)|odont|zahnarzt|tandarts|歯科|牙科/i,
  'tourism=hotel': /h[oô]tel|albergo|gastgewerbe|ホテル|酒店/i,
  'craft=plumber':
    /plumb(?:er|ing)|plomb(?:ier|erie)|fontaner[ií]a|idraulic|sanit[aä]r|loodgieter/i,
  'amenity=pharmacy': /pharmac|apothe[ke]|farmaci|farm[aá]cia|薬局|药房/i,
  'shop=hairdresser':
    /hair(?:dress|cut| salon|styl)|coiff|fris[eö]|peluquer|parrucchier|kapsalon|美容室/i,
  'shop=bakery':
    /bak(?:ery|eries|ing|ed goods)|boulanger|p[aâ]tisser|b[aä]ckerei|panader|panific|bakkerij|artisan (?:bread|pies)|pie (?:shop|bak)|製パン/i,
  'shop=books':
    /book[ -]?(?:shop|store|seller)|rare books|comic(?:s|buch|laden)|buch(?:handlung|laden|angebot|handel|ankauf)|antiquariat|b[uü]cher|librair|librer[ií]a|boekhandel|書店|书店/i,
}

export function placeBrief(brief: string) {
  // Normalize supported Portuguese local searches into the same qualification path.
  const pt = brief
    .trim()
    .match(
      /^(?:encontr[ea]|mostr[ea]|busque|procure)\s+(?:(\d{1,3})\s+)?(?:clientes\s+com\s+)?(farm[aá]cias?|restaurantes?|dentistas?|padarias?|livrarias?|hot[eé](?:is|l))\s+(?:na\s+regi[aã]o\s+de|em)\s+(.+?)[.!?]?$/iu,
    )
  if (pt) {
    const terms = new Map([
      ['farmacia', 'pharmacies'],
      ['restaurante', 'restaurants'],
      ['dentista', 'dentists'],
      ['padaria', 'bakeries'],
      ['livraria', 'bookshops'],
      ['hotel', 'hotels'],
      ['hotei', 'hotels'],
    ])
    const scope = pt[3].split(/\s+com\s+/i)
    if (
      scope.length > 2 ||
      /\b(?:que|tenham?|para|sem|apenas|somente|e|ou|usando|interesse)\b/i.test(scope[0])
    )
      return
    const contacts = scope[1]
      ?.toLowerCase()
      .replace(/e-mail/g, 'email')
      .replace(/telefone/g, 'phone')
    if (contacts && !/^(?:email|phone)(?: (?:e|ou) (?:email|phone))?$/.test(contacts)) return
    const category = terms.get(placeKey(pt[2]).replace(/s$/, ''))
    if (!category) return
    brief =
      'Find ' +
      (pt[1] ? pt[1] + ' ' : '') +
      category +
      ' in ' +
      scope[0] +
      (contacts ? ' with ' + contacts.replace(' e ', ' and ').replace(' ou ', ' or ') : '')
  }
  const websiteEmail =
    /\b(?:website[- ]confirmed emails?|emails? (?:listed |published )?(?:on|from) (?:their|its) (?:own |official )?websites?)\b/i
  const social =
    /\s+(with|on|and) (?:an? )?(?:official )?(Instagram|Facebook|LinkedIn)(?: (?:company )?(?:profile|page|account)s?)?(?=(?: and | with |[.!?]?$))/i
  const socialMatch = social.exec(brief)
  const platform = socialMatch?.[2].toLowerCase()
  const withoutSocial = socialMatch
    ? brief.slice(0, socialMatch.index) +
      brief.slice(socialMatch.index + socialMatch[0].length).replace(/^ and /i, ' with ')
    : brief
  const m = withoutSocial
    .replace(websiteEmail, 'email')
    .replace(/\bwith\s+(.+)$/i, (tail) => normalizeContactWords(tail))
    .trim()
    .replace(/[.!?]$/, '')
    .match(
      /^(?:(?:find|show|give)(?: me)? )?(?:(\d{1,3}) )?(.+?) in ([\p{L}][\p{L} .,'’-]{0,64}?)(?: with (?:a |an )?(?:public |published )?(email|phone)(?: (and|or) (?:a |an )?(?:public |published )?(email|phone))?)?$/iu,
    )
  if (!m || /\b(?:that|who|which|with|without|only|must|near|using|and)\b/i.test(m[3])) return
  const category =
    categories.find((c) => c.pattern.test(m[2])) ?? taxonomyByName.get(m[2].toLowerCase())
  if (!category) return
  const contact = m[4]
    ? m[6] && m[6].toLowerCase() !== m[4].toLowerCase()
      ? m[5].toLowerCase() === 'or'
        ? 'either'
        : 'both'
      : (m[4].toLowerCase() as 'email' | 'phone')
    : undefined
  return {
    platform: ['Instagram', 'Facebook', 'LinkedIn'].find((p) => p.toLowerCase() === platform),
    siteEmail: websiteEmail.test(brief),
    city: m[3].trim(),
    tag: category.tag,
    label: category.label,
    contact,
    limit: Math.max(1, Math.min(100, Number(m[1] || 20))),
  } as const
}
export type PlaceListing = Lead & { directoryProfileHints?: string[] }
export type PlacePlan = NonNullable<ReturnType<typeof placeBrief>>
async function data(params: Record<string, string>, signal: AbortSignal) {
  const url = new URL('https://www.wikidata.org/w/api.php')
  url.search = new URLSearchParams({ ...params, format: 'json' }).toString()
  const res = await fetchApproved(url, 2_000_000, signal)
  if (!res.ok) throw Error('City directory unavailable')
  return JSON.parse(await limited(res, 2_000_000))
}
type CityBoundary = { relation?: string; center?: { lon: number; lat: number } }
const knownCities = new Map<string, { boundary: CityBoundary; expires: number }>()
async function cityBoundary(city: string, signal: AbortSignal) {
  const key = placeKey(city.trim())
  const cached = knownCities.get(key)
  if (cached && cached.expires > Date.now()) return cached.boundary
  const [name, region, ...extra] = city.split(',').map((s) => s.trim())
  if (extra.length || !name) throw Error('Invalid city and region')
  const list = await data(
    { action: 'wbsearchentities', search: name, language: 'en', limit: '10' },
    signal,
  )
  const locations = (list.search ?? []).filter(
    (r: { label: string; description?: string; match?: { text?: string } }) =>
      !/^(?:former|historical|defunct|extinct|administrative body|municipal government|government body)\b/i.test(
        r.description ?? '',
      ) &&
      [r.label, r.match?.text].some((label) => label && placeKey(label) === placeKey(name)) &&
      (!region || placeKey(r.description ?? '').includes(placeKey(region))) &&
      /\b(city|town|capital|municipality|commune|borough|suburb)\b/i.test(r.description ?? ''),
  )
  if (locations.length !== 1) throw Error('City ambiguous or unavailable')
  const id = locations[0].id
  const facts = await data({ action: 'wbgetentities', ids: id, props: 'claims' }, signal)
  const rels = (facts.entities?.[id]?.claims?.P402 ?? []).filter(
    (c: { rank: string; qualifiers?: { P582?: unknown } }) =>
      c.rank !== 'deprecated' && !c.qualifiers?.P582,
  )
  const relation = rels.length === 1 ? rels[0].mainsnak?.datavalue?.value : undefined
  const point = facts.entities?.[id]?.claims?.P625?.find(
    (c: { rank: string }) => c.rank !== 'deprecated',
  )?.mainsnak?.datavalue?.value
  const center =
    Number.isFinite(point?.longitude) && Number.isFinite(point?.latitude)
      ? { lon: Number(point.longitude), lat: Number(point.latitude) }
      : undefined
  if (!center && (typeof relation !== 'string' || !/^\d{1,12}$/.test(relation)))
    throw Error('City boundary unavailable')
  const boundary = {
    relation: typeof relation === 'string' && /^\d{1,12}$/.test(relation) ? relation : undefined,
    center,
  }
  if (knownCities.size >= 128) {
    const oldest = knownCities.keys().next().value
    if (oldest !== undefined) knownCities.delete(oldest)
  }
  knownCities.set(key, { boundary, expires: Date.now() + 86400000 })
  return boundary
}
async function cityMapFeatures(
  relation: string,
  plan: PlacePlan,
  signal: AbortSignal,
): Promise<Element[]> {
  if (!/^\d{1,12}$/.test(relation) || !/^[a-z_]+=[a-z_]+$/.test(plan.tag))
    throw Error('Unsupported map query')
  const [key, value] = plan.tag.split('=')
  const email = "p.tags ?| ARRAY['email','contact:email']"
  const phone = "p.tags ?| ARRAY['phone','contact:phone']"
  const rule =
    plan.contact === 'either'
      ? email + ' OR ' + phone
      : plan.contact === 'both'
        ? email + ' AND ' + phone
        : plan.contact === 'email'
          ? email
          : plan.contact === 'phone'
            ? phone
            : undefined
  const sql = [
    'SELECT p.osm_id,p.osm_type,p.tags,ST_PointOnSurface(p.geom) AS geom',
    'FROM postpass_pointlinepolygon p JOIN postpass_polygon city',
    "ON city.osm_type='R' AND city.osm_id=" + relation + ' AND ST_Covers(city.geom,p.geom)',
    "WHERE p.tags @> '" + JSON.stringify({ [key]: value }) + "' AND p.tags ? 'name'",
    rule ? 'AND (' + rule + ')' : '',
    'ORDER BY p.osm_type,p.osm_id LIMIT 250',
  ].join(' ')
  const url = new URL('https://postpass.geofabrik.de/api/interpreter')
  url.searchParams.set('data', sql)
  const response = await fetchApproved(url, 3_000_000, signal)
  if (!response.ok) throw Error('City map query unavailable')
  const page = JSON.parse(await limited(response, 3_000_000))
  if (page.type !== 'FeatureCollection' || !Array.isArray(page.features))
    throw Error('Invalid city map response')
  const records: Element[] = []
  const types: Record<string, string> = { N: 'node', W: 'way', R: 'relation' }
  for (const feature of page.features) {
    const p = feature?.properties
    if (
      !p ||
      !Object.hasOwn(types, p.osm_type) ||
      !Number.isSafeInteger(p.osm_id) ||
      p.osm_id <= 0 ||
      !p.tags ||
      typeof p.tags !== 'object' ||
      !Object.values(p.tags).every((v) => typeof v === 'string')
    )
      continue
    records.push({ type: types[p.osm_type], id: p.osm_id, tags: p.tags })
  }
  return records
}

export async function searchPlaces(
  plan: PlacePlan,
  signal: AbortSignal,
  boundary = cityBoundary,
  read = elements,
  readCity = cityMapFeatures,
) {
  const { relation, center } = await boundary(plan.city, signal)
  const [key, value] = plan.tag.split('=')
  const query =
    '[out:json][timeout:8];rel(' +
    relation +
    ');map_to_area->.city;nwr["' +
    key +
    '"="' +
    value +
    '"]["name"](area.city);out tags 250;'
  const url = new URL('https://overpass-api.de/api/interpreter')
  url.searchParams.set('data', query)
  let records,
    usedTile = false
  try {
    if (!relation) throw Error('Boundary unavailable')
    try {
      records = await readCity(relation, plan, AbortSignal.any([signal, AbortSignal.timeout(5000)]))
    } catch {
      signal.throwIfAborted()
      records = await read(url, AbortSignal.any([signal, AbortSignal.timeout(4500)]))
    }
  } catch (e) {
    if (!center) throw e
    const { lon, lat } = center
    const box = [lon - 0.006, lat - 0.004, lon + 0.006, lat + 0.004]
      .map((n) => n.toFixed(4))
      .join(',')
    records = await read(
      new URL('https://api.openstreetmap.org/api/0.6/map.json?bbox=' + box),
      signal,
    )
    usedTile = true
  }
  const rows: Lead[] = [],
    seen = new Set<string>()
  for (const r of records) {
    const t = r.tags
    if (
      !t?.name ||
      t[key] !== value ||
      !['node', 'way', 'relation'].includes(r.type) ||
      !Number.isSafeInteger(r.id)
    )
      continue
    if (
      usedTile &&
      (!t['addr:city'] || placeKey(t['addr:city']) !== placeKey(plan.city.split(',')[0]))
    )
      continue
    const listed = (field: string) =>
      [t['contact:' + field], t[field]].flatMap(
        (entry) => entry?.split(';').map((v) => v.trim()) ?? [],
      )
    const email = listed('email').find((v) => /^[^\s;@]+@[^\s;@]+\.[^\s;@]+$/.test(v))
    const phone = listed('phone').find(
      (v) => /^[+\d(][\d() .-]{5,24}$/.test(v) && v.replace(/\D/g, '').length >= 7,
    )
    if (plan.contact && !meetsContact({ email, phone }, plan.contact)) continue
    const businessWebsite = t.website || t['contact:website']
    if (plan.siteEmail && !businessWebsite) continue
    const id = 'live-osm-' + r.type + '-' + r.id
    const keys = [id, email?.toLowerCase(), phone?.replace(/\D/g, '')].filter(
      (s): s is string => !!s,
    )
    if (keys.some((k) => seen.has(k))) continue
    keys.forEach((k) => seen.add(k))
    rows.push({
      id,
      name: t.name,
      businessWebsite,
      kind: plan.label,
      market: plan.city,
      address: [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '),
      email,
      phone,
      source: 'https://www.openstreetmap.org/' + r.type + '/' + r.id,
      signal: usedTile
        ? 'City address listed by OpenStreetMap contributors.'
        : 'Listed within the city boundary by OpenStreetMap contributors.',
      checked: new Date().toISOString(),
    })
    if (rows.length >= plan.limit) break
  }
  return {
    rows,
    inspected: records.filter((r) => r.tags?.[key] === value).length,
    partial: usedTile,
  }
}

async function directoryCandidates(plan: PlacePlan, signal: AbortSignal, minimum = plan.limit) {
  const boundary = await cityBoundary(plan.city, signal)
  if (plan.tag.startsWith('overture=')) {
    if (!boundary.center) throw Error('City centre unavailable')
    return overturePlaces(plan, boundary.center, signal)
  }
  const dataset =
    boundary.center && supportsOvertureCategory(plan.tag)
      ? await overturePlaces(
          plan,
          boundary.center,
          AbortSignal.any([signal, AbortSignal.timeout(6000)]),
        ).catch(() => undefined)
      : undefined
  if (dataset && dataset.rows.length >= minimum) return dataset
  let map
  try {
    map = await searchPlaces(plan, signal, async () => boundary)
  } catch (error) {
    if (dataset) return dataset
    throw error
  }
  if (!dataset?.rows.length) return map
  const rows = [...dataset.rows]
  for (const row of map.rows) {
    if (rows.length >= plan.limit) break
    if (
      !rows.some(
        (r) =>
          (row.email && row.email.toLowerCase() === r.email?.toLowerCase()) ||
          (row.phone && row.phone.replace(/\D/g, '') === r.phone?.replace(/\D/g, '')) ||
          placeKey(row.name) === placeKey(r.name),
      )
    )
      rows.push(row)
  }
  return { rows, inspected: map.inspected + dataset.inspected, partial: map.partial }
}

export async function confirmPlaceEmails(
  rows: PlaceListing[],
  plan: PlacePlan,
  signal: AbortSignal,
  lookup = businessContact,
  routing = mailRouting,
) {
  const platforms = [
    ...directories,
    ...socials,
    'linkedin.com',
    'yelp.com',
    'tripadvisor.com',
    'booking.com',
    'linktr.ee',
    'x.com',
    'tiktok.com',
  ]
  const candidates = rows
    .filter((row) => {
      if (!row.businessWebsite) return false
      try {
        return !onDomain(publicUrl(row.businessWebsite).hostname, platforms)
      } catch {
        return false
      }
    })
    .slice(0, 30)
  const checks = {
    eligibleSites: candidates.length,
    attempted: 0,
    readError: 0,
    readFailures: { timeLimit: 0, accessPolicy: 0, other: 0 },
    noMatchingEmail: 0,
    published: 0,
    unavailableMailDomain: 0,
  }
  const domains = new Map<string, Promise<MailRouting>>()
  async function check({ directoryProfileHints, ...row }: PlaceListing) {
    const normalize = (value: string) =>
      placeKey(value)
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
    const name = normalize(row.name),
      city = normalize(plan.city.split(',')[0])
    const identifies = (text: string, links: string[]) => {
      const words = ' ' + normalize(text) + ' '
      const number = row.phone?.replace(/\D/g, '').slice(-9)
      return (
        (name.length >= 3 &&
          words.includes(' ' + name + ' ') &&
          words.includes(' ' + city + ' ')) ||
        (!!number &&
          number.length === 9 &&
          [
            ...links.filter((l) => /^tel:/i.test(l)),
            ...(text.match(/\+?\d[\d(). -]{6,24}\d/g) || []),
          ].some((v) => v.replace(/\D/g, '').endsWith(number)))
      )
    }
    checks.attempted++
    const siteSignal = AbortSignal.any([signal, AbortSignal.timeout(7500)])
    const socialOnly =
      !!plan.platform && (!plan.siteEmail || (plan.contact === 'either' && !!row.phone))
    const contact = await lookup(
      row.businessWebsite!,
      socialOnly ? 'social' : 'email',
      siteSignal,
      undefined,
      publisherOfferings[plan.tag],
      identifies,
      row.name,
      plan.platform,
      directoryProfileHints,
    ).catch((error) => {
      if (siteSignal.aborted) checks.readFailures.timeLimit++
      else if (/^Robot(?:s exclusion| access unavailable)$/.test(error?.message))
        checks.readFailures.accessPolicy++
      else checks.readFailures.other++
      checks.readError++
      return null
    })
    if (contact === null) return
    if (socialOnly) {
      const profiles = contact?.socials?.filter((s) => s.platform === plan.platform)
      if (!profiles?.length || (plan.contact && !meetsContact(row, plan.contact))) return
      return {
        ...row,
        ...(plan.siteEmail ? { email: undefined } : {}),
        socials: profiles,
        source: profiles[0].source,
        directory: row.source,
        signal:
          'The matched business website links to this ' +
          plan.platform +
          ' profile. Listed contact details come from the directory.',
      }
    }
    if (
      !contact?.email ||
      !meetsContact({ email: contact.email, phone: row.phone }, plan.contact ?? 'email')
    ) {
      checks.noMatchingEmail++
      return
    }
    checks.published++
    const domain = contact.email.split('@')[1].toLowerCase()
    let route = domains.get(domain)
    if (!route) {
      route = routing(domain, AbortSignal.any([signal, AbortSignal.timeout(1500)]))
      domains.set(domain, route)
    }
    const mailDomain = await route
    if (mailDomain === 'unavailable') {
      checks.unavailableMailDomain++
      return
    }
    return {
      mailDomain,
      ...row,
      email: contact.email,
      ...(contact.socials?.length ? { socials: contact.socials } : {}),
      source: contact.source,
      directory: row.source,
      signal: [
        !row.email
          ? 'The business website supplied an email missing from the directory.'
          : row.email.toLowerCase() === contact.email.toLowerCase()
            ? 'The business website confirms the directory email.'
            : 'The business website publishes a different email from the directory.',
        ...(mailDomain === 'mx' ? ['The email domain publishes a mail exchanger.'] : []),
        'Location and any phone number come from the directory.',
      ].join(' '),
    }
  }
  // A slow publisher occupies one slot. Other slots keep working down the ranked list.
  let next = 0
  const matches = new Map<string, { index: number; row: Lead }>()
  async function worker() {
    while (next < candidates.length && matches.size < plan.limit && !signal.aborted) {
      const index = next++
      const row = await check(candidates[index])
      if (!row) continue
      const key = plan.platform
        ? (row.socials?.find((s) => s.platform === plan.platform)?.url ?? row.id)
        : row.email!.toLowerCase()
      const previous = matches.get(key)
      if (!previous || index < previous.index) matches.set(key, { index, row })
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, candidates.length) }, worker))
  const ranked = [...matches.values()].sort((a, b) => a.index - b.index)
  return { rows: ranked.slice(0, plan.limit).map((match) => match.row), checks }
}

export async function searchLocalDirectories(plan: PlacePlan, signal: AbortSignal) {
  if (!plan.siteEmail && !plan.platform) return directoryCandidates(plan, signal)
  const candidates = await directoryCandidates(
    {
      ...plan,
      siteEmail: !!plan.platform || plan.contact !== 'either',
      contact:
        plan.platform && !plan.siteEmail
          ? plan.contact
          : plan.contact === 'both'
            ? 'phone'
            : undefined,
      limit: Math.min(60, Math.max(24, plan.limit * 6)),
    },
    AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    Math.min(30, Math.max(8, plan.limit * 3)),
  )
  const { rows, checks } = await confirmPlaceEmails(candidates.rows, plan, signal)
  if (!plan.platform && plan.contact === 'either') {
    for (const row of candidates.rows) {
      if (rows.length >= plan.limit) break
      if (row.phone && !rows.some((match) => match.id === row.id))
        rows.push({ ...row, email: undefined })
    }
  }
  return plan.platform && !plan.siteEmail
    ? {
        ...candidates,
        rows,
        profileChecks: {
          attempted: checks.attempted,
          unavailable: checks.readError,
          matched: rows.length,
        },
      }
    : { ...candidates, rows, websiteChecks: checks }
}
