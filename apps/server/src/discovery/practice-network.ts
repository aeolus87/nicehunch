import { parse, type DefaultTreeAdapterMap } from 'parse5'
import { socialWebsite } from './social-website.js'
import { fetchApproved } from './fetch-approved.js'
import { limited } from './public-page.js'

type Node = DefaultTreeAdapterMap['node']
type El = DefaultTreeAdapterMap['element']
const attr = (n: El, key: string) => n.attrs.find((a) => a.name === key)?.value ?? ''
const has = (n: El, cls: string) => attr(n, 'class').split(/\s+/).includes(cls)
const text = (n: Node): string =>
  'value' in n ? n.value : 'childNodes' in n ? n.childNodes.map(text).join('') : ''
function descendants(n: Node, keep: (e: El) => boolean): El[] {
  const result: El[] = []
  function visit(node: Node) {
    if ('tagName' in node && keep(node)) result.push(node)
    if ('childNodes' in node) node.childNodes.forEach(visit)
  }
  visit(n)
  return result
}
export function networkListings(html: string, url: URL, includeBlank = false, allSites = false) {
  const document = parse(html)
  const cards = descendants(document, (e) => has(e, 'geodir-post'))
  if (!cards.length && !/no records (?:were )?found/i.test(text(document)))
    throw Error('Unreadable practice listings')
  const candidates = []
  for (const card of cards) {
    const links = descendants(card, (e) => e.tagName === 'a')
    const websites = descendants(card, (e) => has(e, 'geodir-field-website'))
      .flatMap((field) => descendants(field, (e) => e.tagName === 'a'))
      .map((a) => socialWebsite(attr(a, 'href')))
    const social = websites[0]
    if (
      !allSites &&
      (websites.length ? !social || !websites.every((s) => s?.url === social.url) : !includeBlank)
    )
      continue
    const link = links.find(
      (a) =>
        attr(a, 'href').startsWith(url.href) &&
        /^[-\w]+\/$/.test(attr(a, 'href').slice(url.href.length)) &&
        text(a).trim(),
    )
    if (!link) continue
    const name = text(link).trim(),
      source = attr(link, 'href')
    const tags: Record<string, string> = social ? { website: social.url } : {}
    for (const [field, pattern] of [
      ['email', /[\w.+%-]+@[\w.-]+\.[a-z]{2,}/gi],
      ['phone', /(?:\+61|0)[\s().-]*[23478](?:[\s().-]*\d){8}\b/g],
    ] as const) {
      const values = new Set(
        descendants(
          card,
          (e) =>
            has(e, 'geodir-field-' + field) ||
            (field === 'phone' && has(e, 'geodir-field-phone_number')),
        ).flatMap((e) => text(e).match(pattern) ?? []),
      )
      if (values.size === 1) tags[field] = [...values][0]
    }
    if (includeBlank && !tags.phone && !tags.email) continue
    candidates.push({ id: 'live-airflow-' + source.slice(url.origin.length), name, source, tags })
  }
  return { inspected: cards.length, candidates }
}
export async function practiceNetwork(suburb: string, signal: AbortSignal, allSites = false) {
  const url = new URL(
    'https://airflowdentalspa.com.au/practice/australia-1/new-south-wales/' +
      suburb.toLowerCase().replaceAll(' ', '-') +
      '/',
  )
  const res = await fetchApproved(url, 850000, signal)
  if (!res.ok) throw Error('Practice network unavailable')
  return networkListings(await limited(res, 850000), url, true, allSites)
}
