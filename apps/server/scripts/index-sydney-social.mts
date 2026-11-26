// uvx overturemaps download --bbox=150.65,-34.13,151.35,-33.57 --type=place -f geojsonseq -o /tmp/nh-overture-sydney.geojsonseq
// From apps/server: node --import tsx scripts/index-sydney-social.mts /tmp/nh-overture-sydney.geojsonseq
import { createReadStream } from 'node:fs'
import { readFile, writeFile, rename } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { socialWebsite } from '../src/discovery/social-website.js'
const input = process.argv[2]
const state = JSON.parse(await readFile(input + '.state', 'utf8'))
if (
  state.type !== 'place' ||
  JSON.stringify([state.bbox.xmin, state.bbox.ymin, state.bbox.xmax, state.bbox.ymax]) !==
    JSON.stringify([150.65, -34.13, 151.35, -33.57]) ||
  !/^\d{4}-\d{2}-\d{2}\.\d+$/.test(state.last_release)
)
  throw Error('Expected the published Sydney places extract')
type Practice = {
  id: string
  name: string
  phones: string[]
  url: string
  suburb: string
  street: string
  email: string
  source: string
}
const candidates: Practice[] = []
let dentalRecords = 0
for await (const line of createInterface({ input: createReadStream(input), crlfDelay: Infinity })) {
  const f = JSON.parse(line.charCodeAt(0) === 30 ? line.slice(1) : line),
    p = f.properties,
    t = p.taxonomy
  if (
    !(
      t?.hierarchy?.includes('dental_clinic') ||
      ['dentist', 'dental_clinic', 'orthodontist', 'general_dentistry'].includes(t?.primary)
    )
  )
    continue
  const address = p.addresses?.find(
    (a: { country?: string; region?: string }) =>
      a.country === 'AU' && ['NSW', 'AU-NSW'].includes(a.region ?? ''),
  )
  if (!address || !p.names?.primary) continue
  dentalRecords++
  const urls: string[] = p.websites ?? []
  const meta = p.sources?.find(
    (s: { dataset: string; record_id: string }) =>
      s.dataset === 'meta' && /^\d+$/.test(s.record_id),
  )
  for (const url of urls) {
    const row = {
      id: f.id,
      name: p.names.primary,
      phones: p.phones ?? [],
      email: p.emails?.length === 1 ? p.emails[0] : '',
      suburb: address.locality || 'Sydney',
      street: address.freeform || '',
      url,
      source: meta
        ? 'https://www.facebook.com/' + meta.record_id
        : 'https://explore.overturemaps.org/?lat=' +
          f.geometry.coordinates[1] +
          '&lng=' +
          f.geometry.coordinates[0] +
          '&zoom=19',
    }
    const profile = socialWebsite(url)
    if (profile && urls.every((u) => socialWebsite(u)?.url === profile.url)) {
      candidates.push({ ...row, url: profile.url })
      break
    }
  }
}
const file = new URL('../src/discovery/sydney-social-index.json', import.meta.url)
if (!dentalRecords) throw Error('Empty or unreadable dental extract')
await writeFile(
  new URL(file.href + '.tmp'),
  JSON.stringify(
    {
      release: state.last_release,
      attribution: 'Overture Maps Foundation · Meta · CDLA-Permissive-2.0',
      license: 'https://cdla.dev/permissive-2-0/',
      dentalRecords,
      candidates,
    },
    null,
    2,
  ) + '\n',
)
await rename(new URL(file.href + '.tmp'), file)
console.log(dentalRecords + ' dental records; ' + candidates.length + ' social website records')
