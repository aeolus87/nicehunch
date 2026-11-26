import { fetchApproved } from './fetch-approved.js'
import { limited } from './public-page.js'

export type Element = { type: string; id: number; tags?: Record<string, string> }
export type Candidate = {
  id: string
  name: string
  site?: string
  suburb?: string
  recoveredSite?: boolean
  address: string
  directory: string
}
// First-party URL hints for individually reviewed OSM records in the Sydney fallback.
// Directory websites take precedence. The live identity, service and email checks still apply.
const clinicSites: Record<string, string> = {
  'node-5819808854': 'https://www.boutiquedentalcare.com.au/',
  'node-5892492051': 'https://www.chatswooddentalcare.com.au/',
  'node-8512019301': 'https://www.icarefamilydental.com.au/',
  'node-12254028045': 'https://sydneysmilesdental.com.au/',
  'node-12486038073': 'https://careimplants.com.au/',
  'node-13459338143': 'https://www.lokdentists.com.au/',
  'way-444592646': 'https://qcdental.com.au/',
}
const overpass = 'https://overpass-api.de/api/interpreter'
const bounds = [
  '151.177,-33.8,151.187,-33.792',
  '151.204,-33.873,151.214,-33.865',
  '151.234,-33.895,151.254,-33.886',
]
export async function elements(url: URL, signal: AbortSignal) {
  const res = await fetchApproved(url, 12_000_000, signal)
  if (!res.ok) throw Error('Directory unavailable')
  const body = JSON.parse(await limited(res, 12_000_000))
  if (!Array.isArray(body.elements) || body.remark) throw Error('Incomplete directory response')
  return body.elements as Element[]
}
export async function discover(signal: AbortSignal) {
  let rows: Element[],
    scope = 'Greater Sydney pilot area'
  try {
    const url = new URL(overpass)
    url.searchParams.set(
      'data',
      '[out:json][timeout:12];(nwr["amenity"="dentist"]["name"](-33.98,151.03,-33.77,151.30);nwr["healthcare"="dentist"]["name"](-33.98,151.03,-33.77,151.30););out tags 120;',
    )
    rows = await elements(url, AbortSignal.any([signal, AbortSignal.timeout(8500)]))
  } catch {
    signal.throwIfAborted()
    scope = 'Chatswood, Sydney CBD and Bondi Junction pilot areas'
    rows = []
    let ok = 0
    for (const box of bounds) {
      try {
        rows.push(
          ...(await elements(
            new URL('https://api.openstreetmap.org/api/0.6/map.json?bbox=' + box),
            AbortSignal.any([signal, AbortSignal.timeout(12000)]),
          )),
        )
        ok++
      } catch {
        signal.throwIfAborted()
      }
    }
    if (!ok) throw Error('Both directory sources were unavailable.')
    if (ok < bounds.length) scope += ' (partial directory coverage)'
  }
  const found = new Map<string, Candidate>()
  for (const r of rows) {
    const t = r.tags
    if (
      !t?.name ||
      !(t.amenity === 'dentist' || t.healthcare === 'dentist') ||
      !['node', 'relation', 'way'].includes(r.type) ||
      !Number.isSafeInteger(r.id)
    )
      continue
    const id = 'live-osm-' + r.type + '-' + r.id
    const listed = t.website || t['contact:website'] || t.url
    const hint = clinicSites[r.type + '-' + r.id]
    found.set(id, {
      id,
      name: t.name,
      suburb: t['addr:suburb'],
      site: listed || hint,
      recoveredSite: !listed && !!hint,
      address: [t['addr:housenumber'], t['addr:street'], t['addr:suburb']]
        .filter(Boolean)
        .join(' '),
      directory: 'https://www.openstreetmap.org/' + r.type + '/' + r.id,
    })
  }
  return { scope, candidates: [...found.values()] }
}
