import { createHash } from 'node:crypto'
import { attributedEmail, employerMailboxOn, publisherReader } from './contact.js'
import { fetchApproved } from './fetch-approved.js'
import { limited, publicUrl } from './public-page.js'
import { searchStaff } from './staff-directory.js'
import type { Lead } from '../leads/lead.model.js'

const products = { shoe: 'Q22676', footwear: 'Q22676', bicycle: 'Q11442', bike: 'Q11442' } as const
export function productContactBrief(prompt: string) {
  const match =
    /^(?:find|show)(?: me)? (?:the |a )?(?:work |public |published )?email (?:address )?(?:of|for) (?:the |a )?(head of marketing|marketing director|head of sales|sales director) at (?:a |an )?(shoe|footwear|bicycle|bike) (?:brand|manufacturer)[.!?]?$/i.exec(
      prompt.trim(),
    )
  if (match) return { role: match[1], product: match[2].toLowerCase() as keyof typeof products }
}

type Plan = NonNullable<ReturnType<typeof productContactBrief>>
async function employers(product: Plan['product'], signal: AbortSignal) {
  const url = new URL('https://query.wikidata.org/sparql')
  url.search = new URLSearchParams({
    format: 'json',
    query:
      'SELECT DISTINCT ?employer ?site WHERE { ?employer wdt:P1056 wd:' +
      products[product] +
      '; wdt:P856 ?site. FILTER NOT EXISTS { ?employer wdt:P576 ?ended } } ORDER BY ?employer ?site LIMIT 30',
  }).toString()
  const res = await fetchApproved(url, 180000, signal)
  if (!res.ok) throw Error('Manufacturer directory unavailable')
  const data = JSON.parse(await limited(res, 180000))
  const found = new Map<string, { address: string; source: string }>()
  for (const item of data.results.bindings) {
    const id = /^https?:\/\/www\.wikidata\.org\/entity\/(Q\d+)$/.exec(item.employer?.value)?.[1]
    if (!id || [...found.values()].some((v) => v.source.endsWith('/' + id))) continue
    try {
      const site = publicUrl(item.site.value)
      const host = site.hostname.replace(/^www\./, '')
      if (!found.has(host))
        found.set(host, { address: site.origin, source: 'https://www.wikidata.org/wiki/' + id })
    } catch {
      /* An unusable website cannot identify staff. */
    }
  }
  return [...found.values()]
}

export function namedMailboxBrief(prompt: string) {
  const request = prompt
    .trim()
    .replace(
      /^(?:what(?:['’]s| is)|find(?: me)?|get(?: me)?) (.+?)['’]s ((?:(?:public|published|work|business) )*email(?: address)?) (at|from) (\S+)$/iu,
      'Find the $2 for $1 at $4',
    )
  const match =
    /^(?:find|show|get)(?: me)? (?:the |a )?(?:public |published |work |business )*email(?: address)? (?:of|for) ([\p{L}][\p{L}'’.-]*(?: [\p{L}][\p{L}'’.-]*){1,5}) at ((?:[a-z0-9-]+\.)+[a-z]{2,})[.!?]?$/iu.exec(
      request,
    )
  if (
    !match ||
    /\b(?:head|director|manager|vp|officer|founder|chief|president|engineer|team|staff|and|or)\b/i.test(
      match[1],
    )
  )
    return
  return { name: match[1], domain: match[2].toLowerCase() }
}

type MailboxInput = NonNullable<ReturnType<typeof namedMailboxBrief>>

export function batchMailboxBrief(prompt: string) {
  const list =
    /^(?:find|show|get)(?: me)? (?:the )?(?:(?:work|business|published|public) )*emails?(?: addresses)? for[:\s]+([\s\S]+)$/iu.exec(
      prompt,
    )?.[1]
  if (!list) return
  const entries = list.split(/\s*[,;\n]\s*(?:and\s+)?|\s+and\s+/iu)
  if (entries.length < 2) return
  const people = new Map<string, MailboxInput>()
  for (const entry of entries) {
    const person = namedMailboxBrief('Find email for ' + entry.trim())
    if (!person) return
    people.set(person.name.normalize('NFKC').toLowerCase() + '|' + person.domain, person)
  }
  return [...people.values()]
}

export async function findBatchMailboxes(
  people: MailboxInput[],
  signal: AbortSignal,
  reader = publisherReader,
  web?: Parameters<typeof findNamedMailbox>[3],
) {
  const rows: Lead[] = []
  const warnings: string[] = []
  let screened = 0
  for (let i = 0; i < people.length; i += 3) {
    const group = people.slice(i, i + 3)
    if (signal.aborted) {
      for (const p of people.slice(i))
        warnings.push(p.name + ' at ' + p.domain + ': Lookup deadline reached.')
      break
    }
    const batch = await Promise.allSettled(
      group.map((p) =>
        findNamedMailbox(p, AbortSignal.any([signal, AbortSignal.timeout(16000)]), reader, web),
      ),
    )
    screened += group.length
    for (const [j, result] of batch.entries()) {
      const label = group[j].name + ' at ' + group[j].domain
      if (result.status === 'rejected') warnings.push(label + ': Lookup unavailable.')
      else {
        rows.push(...result.value.rows)
        warnings.push(...result.value.warnings.map((w) => label + ': ' + w))
      }
    }
  }
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row.email!, (counts.get(row.email!) ?? 0) + 1)
  const unique = rows.filter((row) => {
    if (counts.get(row.email!) === 1) return true
    warnings.push(row.name + ': Published address also matched another requested person.')
    return false
  })
  return {
    mode: 'web' as const,
    criteria: { market: '', category: 'Named work emails', contact: 'Email' },
    screened,
    rows: unique,
    sources: unique.map((r) => ({ title: r.name, url: r.source, description: r.signal })),
    warnings,
  }
}

// ABF Journal publishes named professional contacts inside employer listings.
export async function tradeDirectoryMailbox(
  name: string,
  domain: string,
  signal: AbortSignal,
  reader = publisherReader,
) {
  const slug = domain.split('.')[0]
  const search = new URL('https://www.abfjournal.com/')
  search.search = new URLSearchParams({ s: slug, post_type: 'listing' }).toString()
  const read = reader(search, signal)
  const index = await read(search)
  const listings = new Set<string>()
  for (const link of index.links) {
    try {
      const url = publicUrl(link, search)
      if (url.origin === search.origin && /^\/listing\/[a-z0-9-]+\/$/.test(url.pathname))
        listings.add(url.href)
    } catch {
      /* Ignore unrelated navigation. */
    }
  }
  const hostname = (href: string) => {
    try {
      return publicUrl(href).hostname.replace(/^www\./, '')
    } catch {
      return ''
    }
  }
  const candidates = await Promise.allSettled(
    [...listings].slice(0, 3).map((href) => read(new URL(href))),
  )
  const matched = candidates.flatMap((c) =>
    c.status === 'fulfilled' &&
    listings.has(c.value.url.href) &&
    c.value.links.some((link) => hostname(link) === domain)
      ? [c.value]
      : [],
  )
  if (matched.length !== 1) return
  const page = matched[0]
  const matches = page.staff.filter((person) => person.name.toLowerCase() === name.toLowerCase())
  const email = attributedEmail(
    name,
    matches.map((p) => [p.email, p.role].join(' ')).join(' '),
  )?.toLowerCase()
  if (!email || !page.links.some((link) => link.toLowerCase().split('?')[0] === 'mailto:' + email))
    return
  const mailDomain = email.split('@')[1]
  if (mailDomain !== domain) {
    if (mailDomain.split('.')[0] !== slug) return
    const site = publicUrl('https://' + domain)
    const home = await reader(site, signal)(site)
    if (
      !home.links.some(
        (link) =>
          hostname(link) === 'legal.' + mailDomain &&
          /\/(privacy|terms)(?:\/|$)/i.test(new URL(link).pathname),
      )
    )
      return
  }
  return { email, source: page.url.href }
}
export async function indexedStaffMailbox(
  name: string,
  domain: string,
  signal: AbortSignal,
  web: (query: string, signal: AbortSignal) => Promise<{ url: string }[]>,
  reader = publisherReader,
) {
  const hits = await web('site:' + domain + ' "' + name + '" email', signal).catch(() => [])
  const pages = new Map<string, URL>()
  for (const hit of hits) {
    try {
      const url = publicUrl(hit.url)
      if (url.hostname === domain || url.hostname.endsWith('.' + domain)) pages.set(url.href, url)
    } catch {
      /* Ignore invalid index entries. */
    }
  }
  const checked = await Promise.allSettled(
    [...pages.values()].slice(0, 3).map(async (url) => {
      const page = await reader(url, signal)(url)
      if (page.url.hostname === domain || page.url.hostname.endsWith('.' + domain))
        return employerMailboxOn(name, domain, page)
    }),
  )
  const proofs = checked.flatMap((result) =>
    result.status === 'fulfilled' && result.value ? [result.value] : [],
  )
  const [proof] = proofs
  if (proof && proofs.every((item) => item.email === proof.email)) return proof
}

export async function findNamedMailbox(
  { name, domain }: NonNullable<ReturnType<typeof namedMailboxBrief>>,
  signal: AbortSignal,
  reader = publisherReader,
  web?: (query: string, signal: AbortSignal) => Promise<{ url: string }[]>,
) {
  let unavailable = false
  let proof = await publishedStaffMailbox(name, 'https://' + domain, signal, reader).catch(() => {
    unavailable = true
    return undefined
  })
  if (!proof && web && !signal.aborted)
    proof = await indexedStaffMailbox(name, domain, signal, web, reader)
  const rows: Lead[] = proof
    ? [
        {
          id:
            'mailbox-' +
            createHash('sha256')
              .update(domain + '|' + name.normalize('NFKC').toLowerCase())
              .digest('hex')
              .slice(0, 24),
          name,
          kind: 'Business contact',
          market: '',
          address: '',
          businessWebsite: 'https://' + domain,
          email: proof.email,
          source: proof.source,
          checked: new Date().toISOString(),
          signal: 'Individual work email published by the employer.',
        },
      ]
    : []
  return {
    mode: 'web' as const,
    criteria: { market: '', category: 'Named work email', contact: 'Email' },
    screened: 1,
    rows,
    sources: rows.map((row) => ({ title: name, url: row.source, description: row.signal })),
    warnings: proof
      ? []
      : [
          unavailable
            ? 'Employer website unavailable.'
            : 'No individual work email found on the employer pages checked.',
        ],
  }
}

export async function publishedStaffMailbox(
  name: string,
  address: string,
  signal: AbortSignal,
  reader = publisherReader,
) {
  const site = publicUrl(address)
  const host = site.hostname.replace(/^www\./, '')
  const checked = new AbortController()
  const lookupSignal = AbortSignal.any([signal, checked.signal])
  let read = reader(site, lookupSignal, undefined, true)
  const home = await read(site).catch((error) => {
    if (site.hostname.startsWith('www.') || !['ENOTFOUND', 'ENODATA', 6].includes(error?.code))
      throw error
    const www = new URL(site)
    www.hostname = 'www.' + site.hostname
    read = reader(www, lookupSignal, undefined, true)
    return read(www)
  })
  const atHome = employerMailboxOn(name, host, home)
  if (atHome) return atHome
  const targets = new Set<string>()
  for (const href of home.links) {
    try {
      const link = publicUrl(href, home.url)
      if (
        link.origin === home.url.origin &&
        link.href !== home.url.href &&
        /(?:^|[/_-])(?:contact|kontakt|press|presse|media|staff|team|people|leadership|about|impressum)(?:$|[/_.-])/i.test(
          link.pathname,
        )
      )
        targets.add(link.href)
    } catch {
      /* Non-web contact links are handled separately. */
    }
  }
  const ordered = [...targets]
    .sort(
      (a, b) =>
        Number(/(?:staff|team|people)/i.test(new URL(b).pathname)) -
        Number(/(?:staff|team|people)/i.test(new URL(a).pathname)),
    )
    .slice(0, 4)
  try {
    const reads = ordered.map((href) => read(new URL(href)).catch(() => undefined))
    for (const pending of reads) {
      const page = await pending
      if (!page) continue
      const proof = employerMailboxOn(name, host, page)
      if (proof) return proof
    }
  } finally {
    checked.abort()
  }
}

export async function productContacts(
  plan: Plan,
  signal: AbortSignal,
  discover = employers,
  staff = searchStaff,
  mailbox = publishedStaffMailbox,
) {
  const sources: { title: string; url: string; description: string }[] = []
  const rows: Lead[] = []
  const warnings: string[] = []
  let screened = 0,
    named = 0,
    checked = 0,
    readable = 0,
    mailboxLookups = 0
  try {
    const businesses = await discover(plan.product, signal)
    screened = businesses.length
    const pending = businesses.values()
    async function checkEmployers() {
      while (!signal.aborted && !rows.length) {
        const next = pending.next()
        if (next.done) return
        const { address, source } = next.value
        const host = new URL(address).hostname.replace(/^www\./, '')
        sources.push({
          title: host,
          url: source,
          description: 'Listed manufacturer and official website',
        })
        checked++
        const result = await staff(
          { role: plan.role, address },
          AbortSignal.any([signal, AbortSignal.timeout(10500)]),
        ).catch(() => undefined)
        if (!result) continue
        if (result.screened || result.rows.length) readable++
        named += result.rows.length
        for (const row of result.rows) {
          sources.push({
            title: row.name,
            url: row.source,
            description: row.kind + ' at ' + host,
          })
          let email = row.email
          let directory = row.directory
          if (
            email?.toLowerCase().split('@')[1] !== host ||
            !attributedEmail(row.name, email || '')
          ) {
            mailboxLookups++
            const proof = await mailbox(
              row.name,
              address,
              AbortSignal.any([signal, AbortSignal.timeout(5500)]),
            ).catch(() => undefined)
            if (!proof) continue
            email = proof.email
            sources.push({
              title: row.name,
              url: proof.source,
              description: 'Employer-published work email',
            })
            directory = proof.source
          }
          if (email && !rows.some((r) => r.email?.toLowerCase() === email?.toLowerCase())) {
            rows.push({
              ...row,
              email,
              directory,
              organizationSource: source,
              businessWebsite: address,
            })
          }
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, businesses.length) }, checkEmployers))
    if (!rows.length)
      warnings.push(
        'No published individual work email found for the requested role in the employers checked.',
      )
  } catch {
    warnings.push('Manufacturer or staff lookup unavailable.')
  }
  return {
    mode: 'web' as const,
    criteria: { market: '', category: plan.role, contact: 'Email' },
    screened,
    rows,
    sources,
    warnings,
    employerChecks: {
      discovered: screened,
      checked,
      readable,
      named,
      mailboxLookups,
      withWorkEmail: rows.length,
    },
  }
}

function pressSpeaker(text: string, plan: Plan) {
  // Match the named speaker, requested title and employer in the same attribution.
  const quote =
    /\bsaid ([\p{Lu}][\p{L}’'-]+(?: [\p{Lu}][\p{L}’'-]+){1,3}),\s*(?:GVP and |VP and )?(Head of Marketing|Marketing Director|Head of Sales|Sales Director),\s*(?:at )?([A-Za-z][A-Za-z0-9-]{1,60})(?=[.,])/giu
  for (const [, name, title, brand] of text.matchAll(quote)) {
    if (title.toLowerCase() !== plan.role.toLowerCase()) continue
    const goods = products[plan.product] === products.shoe ? 'shoes|footwear' : 'bikes|bicycles'
    if (!new RegExp('\\b' + brand + '(?:®|™)?\\s+(?:' + goods + ')\\b', 'i').test(text)) continue
    const domain = new RegExp('\\bwww\\.(' + brand + '\\.[a-z]{2,12})(?![a-z0-9.-])', 'i').exec(
      text,
    )?.[1]
    if (domain) return { name, title, address: 'https://www.' + domain.toLowerCase() }
  }
}

/** Publisher articles can supply research evidence even without an attributable work email. */
export async function productPress(plan: Plan, signal: AbortSignal, reader = publisherReader) {
  const origin = new URL('https://www.prnewswire.com')
  const read = reader(origin, signal)
  const search = new URL('/search/news/', origin)
  const product = products[plan.product] === products.shoe ? 'footwear' : 'bicycle'
  search.searchParams.set('keyword', product + ' ' + plan.role)
  const index = await read(search)
  const paths = [
    ...new Set(index.links.filter((s) => /^\/news-releases\/[^/?#]+-\d+\.html$/.test(s))),
  ]
  const pages = await Promise.allSettled(
    paths.slice(0, 5).map((path) => read(new URL(path, origin))),
  )
  return pages.flatMap((page) => {
    if (page.status !== 'fulfilled') return []
    const article = page.value
    const body = article.text.toLowerCase()
    if (!body.includes(product) || !body.includes(plan.role.toLowerCase())) return []
    const title = article.url.pathname
      .split('/')
      .pop()!
      .replace(/-\d+\.html$/, '')
      .replaceAll('-', ' ')
    return [
      {
        title,
        speaker: pressSpeaker(article.text, plan),
        url: article.url.href,
        description: 'Press release mentioning ' + product + ' and ' + plan.role + '.',
      },
    ]
  })
}

export async function pressContacts(plan: Plan, signal: AbortSignal, reader = publisherReader) {
  const releases = await productPress(plan, signal, reader)
  const rows: Lead[] = []
  let checked = 0
  const seen = new Set<string>()
  const sources = await Promise.all(
    releases.map(async ({ speaker, ...source }) => {
      if (!speaker) return source
      const key = speaker.address + '|' + speaker.name.toLowerCase()
      if (seen.has(key)) return source
      seen.add(key)
      checked++
      const proof = await publishedStaffMailbox(
        speaker.name,
        speaker.address,
        signal,
        reader,
      ).catch(() => undefined)
      if (proof)
        rows.push({
          id: 'press-' + createHash('sha256').update(key).digest('hex').slice(0, 24),
          name: speaker.name,
          kind: speaker.title,
          address: '',
          market: '',
          email: proof.email,
          businessWebsite: speaker.address,
          source: source.url,
          directory: proof.source,
          signal: 'Named in the release. Individual email published by the employer.',
          checked: new Date().toISOString(),
        })
      return {
        ...source,
        description:
          speaker.name + ' · ' + speaker.title + ' · ' + new URL(speaker.address).hostname,
      }
    }),
  )
  return { sources, rows, checked }
}
