import { parse, type DefaultTreeAdapterMap } from 'parse5'
import { meetsContact, normalizeContactWords, requestedContact } from '@briefavane/core'
import { suburbListings } from './clinic-listing.js'
import { fetchApproved } from './fetch-approved.js'
import { limited } from './public-page.js'
import type { Lead } from '../leads/lead.model.js'

export function practiceBrief(prompt: string) {
  const text = normalizeContactWords(prompt)
    .replace(
      /\.\s*(?:count one row per physical practice|start with an empty shortlist|exclude duplicates)(?=\.|$)/gi,
      '',
    )
    .trim()
  const m = text.match(
    /^(?:(?:find|show)(?: me)? )?(?:(\d{1,3}) )?(?:distinct |unique )?(?:dental (?:clinics?|practices?)|dentists?) in ([a-z][a-z .’-]{0,60}?)\s*,?\s+nsw\s+(\d{4})(?: with (?:either |both )?(?:email|phone)(?: (?:and|or) (?:phone|email))?)?\.?$/i,
  )
  if (!m) return
  return {
    suburb: m[2].trim(),
    postcode: m[3],
    limit: Math.max(1, Math.min(100, Number(m[1] ?? 20))),
    contact: requestedContact(text),
  }
}

type Node = DefaultTreeAdapterMap['node']
type Element = DefaultTreeAdapterMap['element']
const value = (n: Node): string =>
  'value' in n ? n.value : 'childNodes' in n ? n.childNodes.map(value).join(' ') : ''
const text = (n: Node) => value(n).replace(/\s+/g, ' ').trim()
const attr = (n: Element, key: string) => n.attrs.find((a) => a.name === key)?.value ?? ''
type Plan = NonNullable<ReturnType<typeof practiceBrief>>
type Listing = Awaited<ReturnType<typeof suburbListings>>[number]
export function practiceContact(html: string, item: Listing, plan: Plan): Lead | undefined {
  const id = new URL(item.href).pathname.split('/').at(-1)
  if (!id) return
  const phones = new Set<string>(),
    emails = new Set<string>(),
    addresses = new Set<string>()
  let named = false
  function visit(n: Node) {
    if ('tagName' in n) {
      if (n.tagName === 'h1' && text(n).toLowerCase() === item.name.toLowerCase()) named = true
      if (n.tagName === 'a' && attr(n, 'data') === id) {
        const href = attr(n, 'href')
        const phone = href.replace(/^tel:/i, '').replace(/[().\s-]/g, '')
        if (/^tel:/i.test(href) && /^(?:0[23478]\d{8}|\+61[23478]\d{8}|1[38]00\d{6})$/.test(phone))
          phones.add(phone)
        const email = href.match(/^mailto:([^?\s@]+@[^\s@?]+\.[a-z]{2,})(?:\?.*)?$/i)?.[1]
        if (email) emails.add(email)
      }
      if (attr(n, 'class').split(/\s+/).includes('sec_detail')) {
        const lines = n.childNodes.filter((c) => 'tagName' in c && c.tagName === 'p').map(text)
        if (
          lines.length === 2 &&
          lines[0] &&
          lines[1].toLowerCase() === plan.suburb.toLowerCase() + ' nsw ' + plan.postcode
        )
          addresses.add(lines.join(', '))
      }
    }
    if ('childNodes' in n) n.childNodes.forEach(visit)
  }
  visit(parse(html))
  if (!named || addresses.size !== 1) return
  const email = emails.size === 1 ? [...emails][0] : undefined,
    phone = phones.size === 1 ? [...phones][0] : undefined
  if (plan.contact && !meetsContact({ email, phone }, plan.contact)) return
  return {
    id: 'dentist-au-' + id,
    name: item.name,
    kind: 'Dental clinic',
    market: [plan.suburb.toUpperCase(), 'NSW', plan.postcode].join(' '),
    address: [...addresses][0],
    email,
    phone,
    source: item.href,
    signal: 'Practice name and physical address matched the public directory profile.',
    checked: new Date().toISOString(),
  }
}
async function readProfile(url: URL, signal: AbortSignal) {
  if (url.origin !== 'https://www.dentist.com.au' || !url.pathname.startsWith('/dentist-detail/'))
    throw Error('Unexpected directory URL')
  const res = await fetchApproved(url, 500000, signal)
  if (!res.ok) throw Error('Profile unavailable')
  return limited(res, 500000)
}
export async function searchPractices(
  plan: Plan,
  signal: AbortSignal,
  list = suburbListings,
  read = readProfile,
) {
  const rows: Lead[] = [],
    warnings: string[] = []
  let screened = 0
  const seen = new Set<string>()
  try {
    const items = await list(plan.suburb, signal, plan.postcode)
    for (let i = 0; i < items.length && rows.length < plan.limit && !signal.aborted; i += 4) {
      const batch = items.slice(i, i + 4)
      const results = await Promise.allSettled(
        batch.map(async (item) =>
          practiceContact(await read(new URL(item.href), signal), item, plan),
        ),
      )
      for (const r of results) {
        screened++
        if (r.status === 'rejected') {
          warnings.push('Some practice profiles were unavailable.')
          continue
        }
        if (!r.value || rows.length >= plan.limit) continue
        const key = r.value.address.toLowerCase().replace(/[^a-z0-9]/g, '')
        if (seen.has(key)) continue
        seen.add(key)
        rows.push(r.value)
      }
    }
    if (rows.length < plan.limit) warnings.push('Partial coverage of public practice listings.')
  } catch {
    warnings.push('Suburb directory unavailable.')
  }
  return {
    mode: 'web' as const,
    criteria: {
      market: plan.suburb + ' NSW ' + plan.postcode,
      category: 'Dental clinic',
      contact: plan.contact ?? 'Any',
    },
    rows,
    sources: [],
    warnings: [...new Set(warnings)],
    screened,
  }
}
