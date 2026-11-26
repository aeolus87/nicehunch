import { gunzip } from 'node:zlib'
import { promisify } from 'node:util'
import { Compression, PMTiles, type Source } from 'pmtiles'
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { meetsContact, socialAccount } from '@briefavane/core'
import { fetchApproved } from './fetch-approved.js'
import { limited } from './public-page.js'
import type { PlaceListing, PlacePlan } from './world-places.js'

const unzip = promisify(gunzip)
const taxonomies: Record<string, string[]> = {
  'amenity=cafe': ['cafe', 'coffee_shop'],
  'amenity=restaurant': ['restaurant'],
  'amenity=dentist': ['dentist', 'dental_clinic'],
  'tourism=hotel': ['hotel'],
  'craft=plumber': ['plumber', 'plumbing'],
  'amenity=pharmacy': ['pharmacy'],
  'shop=hairdresser': ['hair_salon', 'hairdresser'],
  'shop=bakery': ['bakery'],
  'shop=books': ['bookstore', 'book_store'],
}

export function supportsOvertureCategory(tag: string) {
  return tag.startsWith('overture=') || Object.hasOwn(taxonomies, tag)
}
const fold = (v: string) => v.normalize('NFKD').replace(/\p{M}/gu, '').trim().toLowerCase()
type Properties = Record<string, number | string | boolean>
function json<T>(value: unknown, fallback: T): T {
  return typeof value === 'string' ? JSON.parse(value) : fallback
}

export function overturePlace(
  p: Properties,
  plan: PlacePlan,
  release: string,
): PlaceListing | undefined {
  const accepted = plan.tag.startsWith('overture=') ? [plan.tag.slice(9)] : taxonomies[plan.tag]
  if (
    !accepted?.length ||
    Number(p.confidence || 0) < 0.75 ||
    (p.operating_status && p.operating_status !== 'open') ||
    typeof p.id !== 'string' ||
    !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(p.id) ||
    typeof p['@name'] !== 'string'
  )
    return
  const taxonomy = json<{ primary?: string; hierarchy?: string[] }>(p.taxonomy, {})
  const kinds = [p.basic_category, taxonomy.primary, ...(taxonomy.hierarchy || [])]
  if (!accepted.some((category) => kinds.includes(category))) return
  const address = json<{ locality?: string; freeform?: string }[]>(p.addresses, []).find(
    (a) => fold(a.locality || '') === fold(plan.city.split(',')[0]),
  )
  if (!address) return
  const email = json<string[]>(p.emails, []).find((e) => /^[^\s;@]+@[^\s;@]+\.[^\s;@]+$/.test(e))
  const phone = json<string[]>(p.phones, []).find(
    (t) => /^\+?[\d ()-]{7,25}$/.test(t) && t.replace(/\D/g, '').length >= 7,
  )
  if (plan.contact && !meetsContact({ email, phone }, plan.contact)) return
  const businessWebsite = json<string[]>(p.websites, []).find((url) => /^https?:\/\//i.test(url))
  if (plan.siteEmail && !businessWebsite) return
  return {
    id: 'overture-' + p.id,
    businessWebsite,
    ...(plan.platform
      ? {
          directoryProfileHints: json<string[]>(p.socials, [])
            .map((s) => socialAccount(s))
            .filter((s) => s?.platform === plan.platform)
            .map((s) => s!.url),
        }
      : {}),
    name: p['@name'],
    kind: plan.label,
    market: plan.city,
    address: address.freeform || '',
    email,
    phone,
    source: 'https://explore.overturemaps.org/?mode=inspect&feature=places.place.' + p.id,
    signal: 'Listed in Overture Maps Places, release ' + release + '.',
    checked: new Date().toISOString(),
  }
}

export async function overturePlaces(
  plan: PlacePlan,
  center: { lat: number; lon: number },
  signal: AbortSignal,
) {
  const response = await fetchApproved(
    new URL('https://stac.overturemaps.org/catalog.json'),
    256000,
    signal,
  )
  if (!response.ok) throw Error('Places catalog unavailable')
  const { latest } = JSON.parse(await limited(response, 256000))
  if (typeof latest !== 'string' || !/^\d{4}-\d{2}-\d{2}\.\d+$/.test(latest))
    throw Error('Unknown places release')
  const url =
    'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/' +
    latest +
    '/places.pmtiles'
  let budget = 8_000_000
  const source: Source = {
    getKey: () => url,
    async getBytes(offset, length) {
      if (length <= 0 || (budget -= length) < 0) throw Error('Places byte limit reached')
      const r = await fetch(url, {
        signal,
        redirect: 'error',
        headers: { Range: 'bytes=' + offset + '-' + (offset + length - 1) },
      })
      if (r.status !== 206 || Number(r.headers.get('content-length')) !== length) {
        await r.body?.cancel()
        throw Error('Invalid archive range')
      }
      return { data: await r.arrayBuffer() }
    },
  }
  const archive = new PMTiles(source, undefined, async (bytes, compression) => {
    if (compression === Compression.None) return bytes
    if (compression !== Compression.Gzip) throw Error('Unsupported archive format')
    const result = await unzip(new Uint8Array(bytes), { maxOutputLength: 48_000_000 })
    return result.buffer.slice(
      result.byteOffset,
      result.byteOffset + result.byteLength,
    ) as ArrayBuffer
  })
  const z = 14,
    n = 2 ** z
  const tx = ((center.lon + 180) / 360) * n
  const ty = ((1 - Math.asinh(Math.tan((center.lat * Math.PI) / 180)) / Math.PI) / 2) * n
  const x0 = Math.floor(tx),
    y0 = Math.floor(ty)
  const tiles = [
    [x0, y0],
    [x0 + 1, y0],
    [x0 - 1, y0],
    [x0, y0 + 1],
    [x0, y0 - 1],
  ]
    .filter(([x, y]) => x >= 0 && x < n && y >= 0 && y < n)
    .sort(
      ([a, b], [c, d]) =>
        Math.hypot(a + 0.5 - tx, b + 0.5 - ty) - Math.hypot(c + 0.5 - tx, d + 0.5 - ty),
    )
  const rows: PlaceListing[] = []
  const seen = new Set<string>()
  let inspected = 0
  for (const [x, y] of tiles) {
    if (rows.length >= plan.limit || signal.aborted) break
    const tile = await archive.getZxy(z, x, y, signal).catch((error) => {
      if (!inspected) throw error
      return undefined
    })
    const layer = tile && new VectorTile(new PbfReader(tile.data)).layers.place
    const candidates: { row: PlaceListing; open: boolean; confidence: number }[] = []
    for (let i = 0; layer && i < layer.length; i++) {
      const feature = layer.feature(i)
      inspected++
      const row = overturePlace(feature.properties, plan, latest)
      if (!row) continue
      const point = feature.toGeoJSON(x, y, z).geometry
      if (point.type === 'Point')
        row.source += '#17/' + point.coordinates[1] + '/' + point.coordinates[0]
      candidates.push({
        row,
        open: feature.properties.operating_status === 'open',
        confidence: Number(feature.properties.confidence),
      })
    }
    candidates.sort(
      (a, b) =>
        Number(!!b.row.directoryProfileHints?.length) -
          Number(!!a.row.directoryProfileHints?.length) ||
        Number(b.open) - Number(a.open) ||
        b.confidence - a.confidence ||
        Number(!!b.row.email && !!b.row.phone) - Number(!!a.row.email && !!a.row.phone),
    )
    for (const { row } of candidates) {
      const keys = [
        row.id,
        row.email?.toLowerCase(),
        row.phone?.replace(/\D/g, ''),
        row.address && fold(row.name + ' ' + row.address),
      ].filter(Boolean) as string[]
      if (keys.some((k) => seen.has(k))) continue
      keys.forEach((k) => seen.add(k))
      rows.push(row)
      if (rows.length >= plan.limit) break
    }
  }
  return { rows, inspected, partial: true }
}
