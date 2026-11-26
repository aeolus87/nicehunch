import { linkedinPersonUrl } from '@briefavane/core'
import { startupByHost } from './startup-directory.js'
import { boardCompany } from './startup-vacancy.js'
import { fetchApproved } from './fetch-approved.js'
import { limited } from './public-page.js'
import { createHash } from 'node:crypto'
import { attributedEmail, employerMailboxOn, publisherReader } from './contact.js'
import { publicUrl } from './public-page.js'
import type { Lead } from '../leads/lead.model.js'

export function staffBrief(prompt: string) {
  const match = prompt
    .trim()
    .replace(/[?.!]$/, '')
    .match(
      /^(?:(?:find|show)(?: me)?|who is|who's) (?:the )?([\p{L} ,&-]{3,80}?) (at|on|from) ((?:https?:\/\/)?[\w.-]+\.[a-z]{2,}(?:\/[^\s]*)?)(?: with (?:a |an )?(?:public |published |work |direct )*(email|phone(?: number)?))?$/iu,
    )
  if (!match) return
  try {
    const address = publicUrl(/^https?:/i.test(match[3]) ? match[3] : 'https://' + match[3]).href
    return {
      role: match[1].trim(),
      address,
      allowChart: match[2].toLowerCase() === 'at',
      requireEmail: match[4]?.toLowerCase() === 'email',
      ...(match[4]?.toLowerCase().startsWith('phone') && { requirePhone: true }),
    }
  } catch {
    return
  }
}
const titleKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/vice[ -]president/g, 'vp')
    .replace(/\bof\b/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

function matchesTitle(roles: Set<string>, title: string) {
  const value = titleKey(title)
  if (roles.has(value)) return true
  if (
    [...roles].some(
      (role) => /^c[a-z]o$/.test(founderTitle(role)) && founderTitle(role) === founderTitle(value),
    )
  )
    return true
  // Some charts publish a composite title such as VP Head of Marketing.
  if (value.startsWith('vp head ') && roles.has(value.slice(3))) return true
  // Preserve the published title in the result. Senior and executive VPs
  // hold a VP role, while assistant/associate VPs are distinct grades.
  return roles.has(value.replace(/^(?:senior vp|executive vp|svp|evp) /, 'vp '))
}

const founderTitles = new Map([
  ['chief executive officer', 'ceo'],
  ['chief technology officer', 'cto'],
  ['chief financial officer', 'cfo'],
  ['chief operating officer', 'coo'],
  ['chief marketing officer', 'cmo'],
  ['chief product officer', 'cpo'],
  ['co founder', 'founder'],
  ['cofounder', 'founder'],
  ['founders', 'founder'],
])
const founderTitle = (value: string) => founderTitles.get(titleKey(value)) || titleKey(value)
export function founderRows(html: string, source: URL, host: string, roles: Set<string>): Lead[] {
  const org = boardCompany(html)
  if (
    org?.slug !== source.pathname.split('/').pop() ||
    typeof org.website !== 'string' ||
    publicUrl(org.website).hostname.replace(/^www\./, '') !== host ||
    !Array.isArray(org.founders)
  )
    return []
  const rows: Lead[] = []
  for (const f of org.founders) {
    if (f?.is_active !== true || typeof f.full_name !== 'string' || !f.full_name.trim()) continue
    const title = typeof f.title === 'string' && f.title.trim() ? f.title.trim() : 'Founder'
    const titles = title.split(/[,/&]|\band\b/i).map(founderTitle)
    if (!roles.has('founder') && !titles.some((t: string) => roles.has(t))) continue
    const id =
      'yc-founder-' +
      createHash('sha256')
        .update(host + '|' + f.full_name.toLowerCase())
        .digest('hex')
        .slice(0, 24)
    if (rows.some((r) => r.id === id)) continue
    rows.push({
      id,
      name: f.full_name,
      kind: title,
      market: org.location || '',
      address: '',
      source: source.href,
      signal: 'Listed by Y Combinator as an active founder of ' + org.name + '.',
      checked: new Date().toISOString(),
    })
  }
  return rows
}
async function startupFounders(host: string, roles: Set<string>, signal: AbortSignal) {
  const company = await startupByHost(host)
  if (!company) return []
  const source = new URL(company.source)
  const max = 1_500_000
  const response = await fetchApproved(new URL(source.pathname + '/jobs', source), max, signal)
  if (!response.ok) throw Error('Company board unavailable')
  return founderRows(await limited(response, max), source, host, roles)
}
type Chart = {
  '@type'?: string
  url?: string
  name?: string
  employee?: {
    '@type'?: string
    name?: string
    jobTitle?: string
    email?: string
    sameAs?: unknown
  }[]
}
// The organization record must identify the requested employer domain.
function employerStaff(metadata: unknown[], site: URL) {
  const people: { name: string; role: string; email?: string; profile?: string; phone?: string }[] =
    []
  for (const raw of metadata) {
    const nodes = Array.isArray(raw)
      ? raw
      : raw && typeof raw === 'object' && '@graph' in raw && Array.isArray(raw['@graph'])
        ? raw['@graph']
        : [raw]
    for (const node of nodes) {
      const org = node as Chart | null
      if (
        org?.['@type'] !== 'Organization' ||
        typeof org.url !== 'string' ||
        !Array.isArray(org.employee)
      )
        continue
      let official
      try {
        official = publicUrl(org.url)
      } catch {
        continue
      }
      if (official.hostname.replace(/^www\./, '') !== site.hostname.replace(/^www\./, '')) continue
      for (const p of org.employee) {
        if (
          p?.['@type'] !== 'Person' ||
          typeof p.name !== 'string' ||
          !p.name.trim() ||
          typeof p.jobTitle !== 'string'
        )
          continue
        const profiles = [
          ...new Set(
            (Array.isArray(p.sameAs) ? p.sameAs : [p.sameAs])
              .map(linkedinPersonUrl)
              .filter(Boolean),
          ),
        ]
        people.push({
          profile: profiles.length === 1 ? profiles[0] : undefined,
          name: p.name.trim(),
          role: p.jobTitle,
          email: typeof p.email === 'string' ? attributedEmail(p.name, p.email) : undefined,
        })
      }
    }
  }
  return people
}

export async function publicChart(
  site: URL,
  roles: Set<string>,
  signal: AbortSignal,
  read = publisherReader,
  chart = new URL('https://theorg.com/org/' + site.hostname.replace(/^www\./, '').split('.')[0]),
) {
  const host = site.hostname.replace(/^www\./, '')
  const page = await read(chart, signal)(chart)
  const rows: Lead[] = []
  for (const person of employerStaff(page.metadata, site)) {
    if (!matchesTitle(roles, person.role)) continue
    const key = host + '|' + person.name.toLowerCase() + '|' + titleKey(person.role)
    const id = 'chart-' + createHash('sha256').update(key).digest('hex').slice(0, 24)
    if (rows.some((r) => r.id === id)) continue
    rows.push({
      id,
      name: person.name.trim(),
      kind: person.role,
      ...(person.profile && { professionalProfile: { employerDomain: host, url: person.profile } }),
      market: '',
      address: '',
      source: page.url.href,
      signal: 'The Org lists this person under ' + host + ' as ' + person.role + '.',
      checked: new Date().toISOString(),
    })
  }
  return rows
}
export async function searchStaff(
  {
    role,
    address,
    allowChart = true,
    requireEmail = false,
    requirePhone = false,
    enrichMissingEmail = false,
    parallelChart = false,
  }: {
    role: string
    address: string
    allowChart?: boolean
    requireEmail?: boolean
    requirePhone?: boolean
    enrichMissingEmail?: boolean
    parallelChart?: boolean
  },
  signal: AbortSignal,
  readPublisher = publisherReader,
) {
  const roles = new Set(role.split(/\s+or\s+/i).map(titleKey))
  const rows: Lead[] = [],
    warnings: string[] = []
  let screened = 0
  let companySlug: string | undefined
  let site: URL | undefined
  const stopChart = new AbortController()
  let prefetchedChart: { slug: string; pending: Promise<PromiseSettledResult<Lead[]>> } | undefined
  try {
    site = publicUrl(address)
    if (
      parallelChart &&
      allowChart &&
      !requirePhone &&
      !requireEmail &&
      site.pathname === '/' &&
      !site.search
    ) {
      const slug = site.hostname.replace(/^www\./, '').split('.')[0]
      const chartDeadline = AbortSignal.any([signal, stopChart.signal, AbortSignal.timeout(5500)])
      const pending = publicChart(site, roles, chartDeadline, readPublisher).then(
        (value) => ({ status: 'fulfilled', value }) as const,
        (reason: unknown) => ({ status: 'rejected', reason }) as const,
      )
      prefetchedChart = { slug, pending }
    }
    const publisherBudget = prefetchedChart ? 4500 : 8500
    const read = readPublisher(
      site,
      AbortSignal.any([signal, AbortSignal.timeout(publisherBudget)]),
    )
    const home = await read(site)
    screened++
    for (const raw of home.links) {
      let link
      try {
        link = new URL(raw, home.url)
      } catch {
        continue
      }
      if (/^(?:www\.)?linkedin\.com$/.test(link.hostname)) {
        companySlug = link.pathname.match(/^\/company\/([a-z0-9-]{1,100})(?:\/|$)/i)?.[1]
        if (companySlug) break
      }
    }
    const pages = [home]
    if (
      !home.staff?.some(
        (p) =>
          matchesTitle(roles, p.role) && (!requireEmail || p.email) && (!requirePhone || p.phone),
      )
    ) {
      const links = new Set<string>()
      for (const href of home.links) {
        try {
          const u = publicUrl(href, home.url)
          if (
            u.origin === home.url.origin &&
            u.href !== home.url.href &&
            !/\/(?:blog|news|category|articles)\//i.test(u.pathname) &&
            /\/(?:team|leadership(?:-team)?|staff|front-office|our-(?:team|staff|people)|press|newsroom|about|about-us|company)\/?$/i.test(
              u.pathname,
            )
          )
            links.add(u.href)
        } catch {
          /* Other domains are outside this lookup. */
        }
      }
      const found = await Promise.allSettled(
        [...links].slice(0, 3).map((url) => read(new URL(url))),
      )
      for (const item of found)
        if (item.status === 'fulfilled') {
          pages.push(item.value)
          screened++
        }
    }
    const seen = new Set<string>()
    const candidates = pages.flatMap((page) =>
      [...(page.staff ?? []), ...employerStaff(page.metadata ?? [], page.url)].map((person) => ({
        page,
        person,
      })),
    )
    // Prefer the publisher's contact-bearing listing when a person appears twice.
    candidates.sort(
      (a, b) =>
        Number(!!b.person.email) - Number(!!a.person.email) ||
        Number(!!b.person.profile) - Number(!!a.person.profile),
    )
    for (const { page, person: p } of candidates) {
      const key = p.name.toLowerCase() + '|' + titleKey(p.role)
      if (
        !matchesTitle(roles, p.role) ||
        seen.has(key) ||
        (requireEmail && !enrichMissingEmail && !p.email) ||
        (requirePhone && !p.phone)
      )
        continue
      seen.add(key)
      const email =
        p.email ||
        (enrichMissingEmail
          ? employerMailboxOn(p.name, site.hostname.replace(/^www\./, ''), page)?.email
          : undefined)
      rows.push({
        id:
          'staff-' +
          createHash('sha256')
            .update(site.hostname + '|' + (p.email?.toLowerCase() || key))
            .digest('hex')
            .slice(0, 24),
        name: p.name,
        kind: p.role,
        email,
        ...(p.phone && { phone: p.phone }),
        ...(p.profile && {
          professionalProfile: {
            employerDomain: site.hostname.replace(/^www\./, ''),
            url: p.profile,
          },
        }),
        market: '',
        address: '',
        source: page.url.href,
        signal: 'Named staff listing on ' + page.url.hostname,
        checked: new Date().toISOString(),
      })
    }
  } catch {
    warnings.push('Supplied directory unavailable.')
  }
  if (
    allowChart &&
    (!requireEmail || enrichMissingEmail) &&
    !requirePhone &&
    !rows.length &&
    site?.pathname === '/' &&
    !site.search &&
    !signal.aborted
  ) {
    const titles = new Set([...roles].map(founderTitle))
    if (
      [...titles].some((t) => ['founder', 'ceo', 'cto', 'coo', 'cfo', 'cpo', 'cmo'].includes(t))
    ) {
      try {
        rows.push(...(await startupFounders(site.hostname.replace(/^www\./, ''), titles, signal)))
      } catch {
        warnings.push('Startup founder directory unavailable.')
      }
    }
    try {
      if (!rows.length) {
        const domainSlug = site.hostname.replace(/^www\./, '').split('.')[0]
        const slugs = [
          ...new Set([companySlug, domainSlug].filter((slug): slug is string => !!slug)),
        ]
        for (const slug of slugs) {
          if (signal.aborted) break
          try {
            if (prefetchedChart?.slug === slug) {
              const found = await prefetchedChart.pending
              if (found.status === 'rejected') throw found.reason
              rows.push(...found.value)
            } else {
              const chart = new URL('https://theorg.com/org/' + slug)
              rows.push(...(await publicChart(site, roles, signal, readPublisher, chart)))
            }
            screened++
            if (rows.length) break
          } catch (error) {
            if (slug === slugs.at(-1)) throw error
          }
        }
      }
    } catch {
      warnings.push('Public org chart unavailable.')
    }
    if (!rows.length && !signal.aborted) {
      const more = await researchChart(
        site,
        role,
        AbortSignal.any([signal, AbortSignal.timeout(3500)]),
        readPublisher,
        companySlug,
      )
      rows.push(...more)
      if (more.length) screened++
    }
  }
  stopChart.abort()
  // A published role is still useful if the second source has no matching contact.
  const missing = rows.filter((row) => !row.email && !row.professionalProfile)
  if (
    missing.length &&
    !parallelChart &&
    allowChart &&
    !requireEmail &&
    !requirePhone &&
    site?.pathname === '/' &&
    !site.search &&
    !signal.aborted
  ) {
    const candidates = await researchChart(
      site,
      role,
      AbortSignal.any([signal, AbortSignal.timeout(3500)]),
      readPublisher,
      companySlug,
    )
    if (candidates.length) screened++
    for (const row of missing) {
      const matches = candidates.filter(
        (p) =>
          p.name.normalize('NFKC').toLowerCase() === row.name.normalize('NFKC').toLowerCase() &&
          titleKey(p.kind) === titleKey(row.kind),
      )
      if (matches.length === 1)
        row.professionalProfile = { ...matches[0].professionalProfile, source: matches[0].source }
    }
  }
  return {
    mode: 'web' as const,
    criteria: {
      market: '',
      category: 'Staff directory',
      contact: requireEmail ? 'Email' : requirePhone ? 'Phone' : 'Any',
    },
    rows,
    sources: [],
    warnings,
    screened,
  }
}

export async function researchChart(
  site: URL,
  role: string,
  signal: AbortSignal,
  read = publisherReader,
  companySlug?: string,
) {
  const host = site.hostname.replace(/^www\./, '')
  const roles = new Set(role.split(/\s+or\s+/i).map(titleKey))
  const base = new URL('https://research.crustdata.com/company/')
  const page = read(base, signal)
  const stem = host.split('.')[0]
  const slugs = new Set([stem, ...(companySlug ? [companySlug] : []), host.replaceAll('.', '-')])
  for (const slug of slugs) {
    let chart
    try {
      chart = await page(new URL(slug, base))
    } catch {
      continue
    }
    // The subject of the graph is distinct from companies founded by alumni.
    const matchesHost = chart.metadata.some((raw) => {
      if (!raw || typeof raw !== 'object' || !('@graph' in raw) || !Array.isArray(raw['@graph']))
        return false
      const org = raw['@graph'][0]
      if (org?.['@type'] !== 'Organization' || typeof org.url !== 'string') return false
      try {
        return publicUrl(org.url).hostname.replace(/^www\./, '') === host
      } catch {
        return false
      }
    })
    if (!matchesHost) continue
    return (chart.chartPeople || [])
      .filter((p) => matchesTitle(roles, p.role))
      .map((p) => ({
        name: p.name,
        kind: p.role,
        market: '',
        address: '',
        source: chart.url.href,
        professionalProfile: { employerDomain: host, url: p.profile },
        id:
          'research-chart-' +
          createHash('sha256')
            .update(host + '|' + p.profile)
            .digest('hex')
            .slice(0, 24),
        signal: 'Crustdata lists ' + p.name + ' as ' + p.role + ' at ' + host + '.',
        checked: new Date().toISOString(),
      }))
  }
  return []
}

export async function searchIndexedStaff(
  plan: NonNullable<ReturnType<typeof staffBrief>>,
  found: Awaited<ReturnType<typeof searchStaff>>,
  web: (query: string, signal: AbortSignal) => Promise<{ url: string }[]>,
  read: typeof publisherReader,
  signal: AbortSignal,
) {
  const site = new URL(plan.address)
  const host = site.hostname.replace(/^www\./, '')
  const titles = plan.role.split(/\s+or\s+/i)
  const roles = new Set(titles.map(titleKey))
  const terms = titles.map((title) => '"' + title + '"').join(' OR ')
  const queries = ['site:' + host + ' (' + terms + ')']
  if (!plan.requireEmail && !plan.requirePhone)
    queries.push('site:theorg.com/org "' + host + '" (' + terms + ')')
  const results = await Promise.allSettled(queries.map((query) => web(query, signal)))
  const urls = new Set<string>()
  for (const result of results) {
    if (result.status !== 'fulfilled') continue
    for (const hit of result.value) {
      let u: URL
      try {
        u = publicUrl(hit.url)
      } catch {
        continue
      }
      if (
        u.hostname.replace(/^www\./, '') === host &&
        /\/(?:our[-_])?(?:people|team|staff|leadership|company|about|management)(?:[-_/]|$)/i.test(
          u.pathname,
        ) &&
        !/\/(?:jobs|careers|blog|news|customers|case-studies)\//i.test(u.pathname)
      )
        urls.add(u.href)
      else if (!plan.requireEmail && !plan.requirePhone && u.hostname === 'theorg.com') {
        const org = u.pathname.match(/^\/org\/([a-z0-9-]+)(?:\/|$)/)?.[1]
        if (org && org !== host.split('.')[0]) urls.add('https://theorg.com/org/' + org)
      }
    }
  }
  const checked = await Promise.allSettled(
    [...urls].slice(0, 4).map(async (href) => {
      const url = new URL(href)
      if (url.hostname === 'theorg.com') return publicChart(site, roles, signal, read, url)
      const result = await searchStaff({ ...plan, address: href, allowChart: false }, signal, read)
      return result.rows
    }),
  )
  const seen = new Set<string>()
  for (const result of checked) {
    if (result.status !== 'fulfilled') continue
    for (const row of result.value) {
      const key = row.name.toLowerCase() + '|' + titleKey(row.kind)
      if (!seen.has(key)) found.rows.push(row)
      seen.add(key)
    }
  }
  found.screened += checked.length
  if (!found.rows.length)
    found.warnings.push(
      results.every((r) => r.status === 'rejected')
        ? 'Role web search unavailable.'
        : urls.size
          ? 'Indexed pages yielded no matching staff listing.'
          : 'No employer-matched directory surfaced in web search.',
    )
  return found
}
