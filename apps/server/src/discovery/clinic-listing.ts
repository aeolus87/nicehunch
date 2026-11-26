import { socialAccount } from '@briefavane/core'
// A listed practice website can rule a clinic out. A blank listing cannot establish absence.
import { parse, type DefaultTreeAdapterMap } from 'parse5'
import { fetchApproved } from './fetch-approved.js'
import { limited, publicUrl } from './public-page.js'

type Anchor = DefaultTreeAdapterMap['element']
export const directories = [
  'dentist.com.au',
  'healthshare.com.au',
  'cylex-australia.com',
  'localbusinessguide.com.au',
  'chamberofcommerce.com',
  'myhealth1st.com.au',
  'dentist360.com.au',
  'healthdirect.gov.au',
  'healthengine.com.au',
  'yellowpages.com.au',
  'hotdoc.com.au',
  'bupa.com.au',
  'localsearch.com.au',
  'whitepages.com.au',
  'truelocal.com.au',
]
export const socials = ['facebook.com', 'instagram.com']
export const onDomain = (host: string, domains: string[]) =>
  domains.some((d) => host === d || host.endsWith('.' + d))
const origin = 'https://www.dentist.com.au'
const postcodes: Record<string, string> = {
  Chatswood: '2067',
  Sydney: '2000',
  'Bondi Junction': '2022',
  Campsie: '2194',
  Bankstown: '2200',
  Cabramatta: '2166',
  Eastwood: '2122',
  Burwood: '2134',
  Hurstville: '2220',
  Parramatta: '2150',
  Strathfield: '2135',
  Auburn: '2144',
  Ryde: '2112',
  Blacktown: '2148',
  Liverpool: '2170',
}
const attr = (node: Anchor, key: string) => node.attrs.find((a) => a.name === key)?.value || ''
function anchors(html: string) {
  const found: Anchor[] = []
  function visit(n: DefaultTreeAdapterMap['node']) {
    if ('tagName' in n && n.tagName === 'a') found.push(n)
    if ('childNodes' in n) n.childNodes.forEach(visit)
  }
  visit(parse(html))
  return found
}
const normalized = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
function practiceKey(name: string, suburb: string) {
  const area = normalized(suburb)
  return (' ' + normalized(name) + ' ').replace(' ' + area + ' ', ' ').trim()
}
export function listedProfiles(html: string, suburb: string) {
  const profiles = []
  for (const a of anchors(html)) {
    if (!attr(a, 'class').split(/\s+/).includes('p_profile')) continue
    if (attr(a, 'state') !== 'NSW' || normalized(attr(a, 'city')) !== normalized(suburb)) continue
    const href = attr(a, 'href')
    if (!href.startsWith(origin + '/dentist-detail/')) continue
    const name = a.childNodes
      .map((n) => ('value' in n ? n.value : ''))
      .join('')
      .trim()
    if (name) profiles.push({ name, href })
  }
  return profiles
}
export function listedPracticeSite(html: string) {
  for (const a of anchors(html)) {
    if (attr(a, 'logger_field') !== 'schurl') continue
    try {
      const url = publicUrl(attr(a, 'data'))
      if (
        !onDomain(url.hostname, [
          ...directories,
          ...socials,
          'linktr.ee',
          'linkedin.com',
          'youtube.com',
          'tiktok.com',
          'x.com',
          'twitter.com',
          'maps.google.com',
          'maps.app.goo.gl',
          'goo.gl',
          'healthdirect.gov.au',
        ])
      )
        return url.href
    } catch {
      /* Some profiles have empty or relative links. */
    }
  }
}
const cache = new Map<string, { until: number; rows: ReturnType<typeof listedProfiles> }>()
export async function suburbListings(suburb: string, signal: AbortSignal, postcode?: string) {
  const canonical = Object.keys(postcodes).find((area) => normalized(area) === normalized(suburb))
  const code = postcode ?? (canonical && postcodes[canonical])
  if (!code || !/^\d{4}$/.test(code) || !/^[a-z][a-z .’-]{0,60}$/i.test(suburb))
    throw Error('Unknown suburb')
  suburb = canonical ?? suburb.trim()
  const key = suburb.toLowerCase() + ' ' + code
  let list = cache.get(key)
  if (!list || list.until <= Date.now()) {
    const form = new URLSearchParams({
      module: 'dsearch',
      cmd: 'dentist:results:standard_list:search',
      current_page: '1',
      address: suburb + ', NSW, ' + code,
      type: '',
      value: '',
    })
    const res = await fetchApproved(
      new URL('/index.php/ajax/processing_module', origin),
      350000,
      signal,
      form,
    )
    if (!res.ok) throw Error('Directory unavailable')
    const rows = listedProfiles(await limited(res, 350000), suburb)
    if (!rows.length) throw Error('No readable local listings')
    list = { rows, until: Date.now() + 3600000 }
    if (cache.size >= 128) cache.delete(cache.keys().next().value!)
    cache.set(key, list)
  }
  return list.rows
}
export async function directoryWebsite(name: string, suburb: string, signal: AbortSignal) {
  const rows = await suburbListings(suburb, signal)
  const key = practiceKey(name, suburb)
  if (!key) return
  const generic =
    /^(?:dental|dentist|dentistry|dental (?:care|centre|center|clinic|practice|surgery))$/.test(key)
  const exact = normalized(name)
  if (generic && exact === key) return
  const links = new Set(
    rows
      .filter((r) => (generic ? normalized(r.name) === exact : practiceKey(r.name, suburb) === key))
      .map((r) => r.href),
  )
  if (links.size !== 1) return
  const [href] = links
  const res = await fetchApproved(new URL(href), 500000, signal)
  if (!res.ok) return
  const site = listedPracticeSite(await limited(res, 500000))
  if (site) return { presence: 'Listed website', source: href, site }
}

export function socialWebsiteTags(html: string) {
  const links = anchors(html)
  const websites = links.filter(
    (a) => attr(a, 'logger_field') === 'schurl' && attr(a, 'data').trim(),
  )
  if (!websites.length) return
  const accounts = websites.map((a) => {
    try {
      return socialAccount(publicUrl(attr(a, 'data')).href)
    } catch {
      return undefined
    }
  })
  const account = accounts[0]
  if (!account || accounts.some((a) => !a || a.url !== account.url)) return
  const tags: Record<string, string> = { website: account.url }
  for (const [field, scheme] of [
    ['phone', 'tel:'],
    ['email', 'mailto:'],
  ]) {
    const values = new Set(
      links
        .map((a) => attr(a, 'href'))
        .filter((h) => h.toLowerCase().startsWith(scheme))
        .map((h) => h.slice(scheme.length).split('?')[0].trim())
        .filter(Boolean),
    )
    if (values.size === 1) tags[field] = [...values][0]
  }
  return tags
}
export async function inspectListing(href: string, signal: AbortSignal) {
  const res = await fetchApproved(new URL(href), 500000, signal)
  if (!res.ok) throw Error('Listing unavailable')
  const html = await limited(res, 500000)
  if (!/<h1[\s>]/i.test(html)) throw Error('Unreadable listing')
  return socialWebsiteTags(html)
}
