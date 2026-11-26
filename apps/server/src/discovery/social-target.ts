import { meetsContact, type ClinicCriteria } from '@briefavane/core'
import indexData from './sydney-social-index.json' with { type: 'json' }
import { checkClinic } from './contact.js'
import { practiceNetwork } from './practice-network.js'
import { socialWebsite } from './social-website.js'
import { elements, type Element } from './directory.js'
import { verifyClinic, clinicCheckMs } from './website-batch.js'
import type { Lead } from '../leads/lead.model.js'

const groups = [
  ['Bondi Junction', 'Sydney', 'Chatswood', 'Parramatta'],
  ['Hurstville', 'Bankstown', 'Eastwood', 'Blacktown'],
  ['Liverpool', 'Manly', 'Randwick', 'Surry Hills'],
  ['North Sydney', 'Burwood', 'Marrickville', 'Newtown'],
  ['Castle Hill', 'Penrith', 'Auburn', 'Cabramatta'],
  ['Strathfield', 'Ryde', 'Cronulla', 'Miranda'],
]
export const socialAreaCount = groups.length
export const firstTargetArea = groups[0].join(', ')
type Candidate = { id: string; name: string; source: string; tags: Record<string, string> }
export function listedSocial(tags: Record<string, string>) {
  const fields = [tags.website, tags['contact:website'], tags.url].filter(Boolean)
  const profiles = fields.map(socialWebsite)
  return profiles.length && profiles.every((p) => p && p.url === profiles[0]?.url)
    ? profiles[0]
    : undefined
}
export async function mapSocialCandidates(signal: AbortSignal, read = elements) {
  const endpoint = new URL('https://overpass-api.de/api/interpreter')
  const bounds = '(-34.13,150.65,-33.57,151.35)'
  const dentist = 'nwr[~"^(amenity|healthcare)$"~"^dentist$"]["name"]'
  const social = '[~"^(website|contact:website|url)$"~"(facebook|instagram)[.]com/",i]'
  const contact = '[~"^(phone|email|contact:phone|contact:email)$"~"."]'
  // Apply the two limits after selecting each population. A clinic may publish
  // contact details on its social profile without listing them on the map.
  endpoint.searchParams.set(
    'data',
    '[out:json][timeout:8];' +
      dentist +
      social +
      bounds +
      ';out tags 200;' +
      dentist +
      contact +
      '[!"website"][!"contact:website"][!"url"]' +
      bounds +
      ';out tags 200;',
  )
  let records: Element[]
  const warnings: string[] = []
  try {
    records = await read(endpoint, AbortSignal.any([signal, AbortSignal.timeout(6500)]))
  } catch {
    signal.throwIfAborted()
    const boxes = [
      ['Chatswood', '151.177,-33.8,151.187,-33.792'],
      ['Sydney CBD', '151.204,-33.873,151.214,-33.865'],
      ['Bondi Junction', '151.234,-33.895,151.254,-33.886'],
      ['Parramatta', '150.999,-33.819,151.009,-33.811'],
    ]
    const tiles = await Promise.allSettled(
      boxes.map(([, box]) =>
        read(new URL('https://api.openstreetmap.org/api/0.6/map.json?bbox=' + box), signal),
      ),
    )
    const covered = boxes.filter((_, i) => tiles[i].status === 'fulfilled')
    if (!covered.length) throw Error('Sydney map unavailable')
    warnings.push('Partial Sydney map coverage: ' + covered.map(([name]) => name).join(', '))
    records = tiles.flatMap((tile) => (tile.status === 'fulfilled' ? tile.value : []))
  }
  const unique = new Map(records.map((record) => [record.type + '-' + record.id, record]))
  const candidates = [...unique.values()].flatMap((r) => {
    const t = r.tags
    if (!t?.name || (t.amenity !== 'dentist' && t.healthcare !== 'dentist')) return []
    const contact = t.phone || t.email || t['contact:phone'] || t['contact:email']
    if (!listedSocial(t) && (!contact || t.website || t.url || t['contact:website'])) return []
    return [
      {
        id: 'live-osm-' + r.type + '-' + r.id,
        name: t.name,
        source: 'https://www.openstreetmap.org/' + r.type + '/' + r.id,
        tags: t,
        suburb: t['addr:suburb'] || 'Sydney',
      },
    ]
  })
  return { candidates, warnings }
}
export async function socialTargetArea(
  index: number,
  savedSources: ReadonlySet<string> = new Set(),
  criteria: ClinicCriteria = { noSite: true, contact: 'either' },
) {
  const group = groups[index]
  if (!group) throw Error('Unknown Sydney search group')
  const warnings: string[] = []
  const signal = AbortSignal.timeout(65000)
  const candidates: (Candidate & { suburb: string })[] = []
  let inspected = 0
  if (criteria.noSite && index === 0) {
    const age = Date.now() - Date.parse(indexData.release.slice(0, 10) + 'T00:00:00Z')
    if (age > 60 * 86400000) warnings.push('Sydney Places index needs refresh')
    else {
      for (const record of indexData.candidates) {
        inspected++
        candidates.push({
          id: 'live-overture-' + record.id,
          name: record.name,
          suburb: record.suburb,
          source: record.source,
          tags: {
            website: record.url,
            phone: record.phones.length === 1 ? record.phones[0] : '',
            email: record.email,
            'addr:full': record.street,
          },
        })
      }
    }
  }
  await Promise.all([
    ...group.map(async (suburb) => {
      try {
        const batch = await practiceNetwork(suburb, AbortSignal.timeout(9000), !criteria.noSite)
        inspected += batch.inspected
        candidates.push(...batch.candidates.map((c) => ({ ...c, suburb })))
      } catch {
        warnings.push('Practice network unavailable in ' + suburb)
      }
    }),
    ...(criteria.noSite && index === 0
      ? [
          mapSocialCandidates(AbortSignal.timeout(16500))
            .then((batch) => {
              inspected += batch.candidates.length
              candidates.push(...batch.candidates)
              warnings.push(...batch.warnings)
            })
            .catch(() => warnings.push('Sydney social website map index unavailable')),
        ]
      : []),
  ])
  const reviews: Awaited<ReturnType<typeof verifySocialListings>>['reviews'] = []
  const rows: Lead[] = []
  async function verify(c: (typeof candidates)[number]) {
    if (savedSources.has(c.source)) {
      reviews.push({
        name: c.name,
        source: c.source,
        presence: 'Already saved in this workspace',
        evidence: [c.source],
      })
      return
    }
    if (!criteria.noSite) {
      const { email, phone } = c.tags
      const matched = meetsContact({ email, phone }, criteria.contact)
      reviews.push({
        name: c.name,
        source: c.source,
        presence: matched ? 'Published contact found' : 'Missing requested contact',
        evidence: [c.source],
      })
      if (matched)
        rows.push({
          id: c.id,
          name: c.name,
          kind: 'Dental clinic',
          market: 'Sydney, AU',
          address: c.suburb,
          source: c.source,
          directory: c.source,
          email,
          phone,
          checked: new Date().toISOString(),
          signal: 'Business contact published in the dental practice directory.',
          websitePresence: 'Website not checked',
        })
      return
    }
    const result = await verifySocialListings([c], c.suburb, signal)
    reviews.push(...result.reviews)
    rows.push(...result.rows.filter((row) => meetsContact(row, criteria.contact)))
  }
  candidates.sort((a, b) => Number(!!listedSocial(b.tags)) - Number(!!listedSocial(a.tags)))
  for (let i = 0; i < candidates.length; i += 3)
    await Promise.all(candidates.slice(i, i + 3).map(verify))
  return {
    suburb: group.join(', '),
    scope: group.join(', '),
    inspected,
    reviews,
    rows,
    warnings,
    nextArea: groups[index + 1]?.join(', '),
    totalAreas: groups.length,
  }
}
export async function verifySocialListings(
  candidates: Candidate[],
  suburb: string,
  signal: AbortSignal,
) {
  const reviews: { name: string; source: string; presence: string; evidence?: string[] }[] = []
  const rows: Lead[] = []
  for (const c of candidates) {
    const profile = listedSocial(c.tags)
    let presence = 'Verification incomplete'
    let evidence = profile ? [profile.url] : [c.source]
    try {
      const indexed = c.id.startsWith('live-overture-')
      const domain = c.tags.email?.split('@')[1]
      if (domain && !/^(?:gmail|hotmail|outlook|yahoo|icloud|bigpond|live)\./i.test(domain)) {
        const proof = await checkClinic(
          c.name,
          'https://' + domain,
          AbortSignal.any([signal, AbortSignal.timeout(8000)]),
          undefined,
          c.tags.email,
        ).catch(() => undefined)
        if (proof && proof.email.toLowerCase() === c.tags.email.toLowerCase()) {
          reviews.push({
            name: c.name,
            source: c.source,
            presence: 'Practice website confirmed',
            evidence: [...evidence, proof.source],
          })
          continue
        }
      }
      const r = await verifyClinic(
        c.name,
        suburb,
        c.tags,
        AbortSignal.any([signal, AbortSignal.timeout(clinicCheckMs)]),
        undefined,
        !indexed,
        'either',
      )
      presence = r.presence
      evidence = [...new Set([...evidence, ...(r.sources ?? []), ...(r.source ? [r.source] : [])])]
      if (
        (r.email || r.phone) &&
        r.sources?.length &&
        ['Social profile found', 'No standalone site found'].includes(r.presence)
      ) {
        const checked = new Date().toISOString()
        rows.push({
          id: c.id,
          name: c.name,
          kind: 'Dental clinic',
          market: 'Sydney, AU',
          address: suburb,
          email: r.email,
          phone: r.phone,
          source: c.source,
          directory: c.source,
          checked,
          websitePresence: r.presence,
          socials: profile
            ? [{ url: profile.url, platform: profile.platform, source: c.source, checked }]
            : [],
          signal:
            'No standalone practice site found. Independent sources checked: ' +
            r.sources.join(', '),
        })
      }
    } catch {
      /* Keep incomplete checks out of the count. */
    }
    reviews.push({ name: c.name, source: c.source, presence, evidence })
  }
  return { rows, reviews }
}
