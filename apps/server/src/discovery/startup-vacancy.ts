import { parse, type DefaultTreeAdapterMap } from 'parse5'
import { limited } from './public-page.js'
import { fetchApproved } from './fetch-approved.js'

type Node = DefaultTreeAdapterMap['node']
function pageState(node: Node): string | undefined {
  const value = 'attrs' in node && node.attrs.find((a) => a.name === 'data-page')?.value
  if (value) return value
  if ('childNodes' in node)
    for (const child of node.childNodes) {
      const found = pageState(child)
      if (found) return found
    }
}
export function boardCompany(html: string) {
  const raw = pageState(parse(html))
  if (!raw) throw Error('Company board unreadable')
  return JSON.parse(raw)?.props?.company
}
type Vacancy = { title: string; location: string; url: string }
function boardListings(html: string, company: URL) {
  const jobs: Vacancy[] = []
  const raw = pageState(parse(html))
  if (!raw) throw Error('Job board unreadable')
  const data = JSON.parse(raw)?.props
  if (data?.company?.slug !== company.pathname.split('/').pop() || !Array.isArray(data.jobPostings))
    throw Error('Job board mismatch')
  for (const job of data.jobPostings) {
    if (
      !job ||
      job.companyUrl !== company.pathname ||
      typeof job.title !== 'string' ||
      !job.title.trim() ||
      !job.applyUrl ||
      job.isIncomplete ||
      typeof job.url !== 'string'
    )
      continue
    if (!URL.canParse(job.url, company)) continue
    const url = new URL(job.url, company)
    if (
      url.origin !== company.origin ||
      !url.pathname.startsWith(company.pathname + '/jobs/') ||
      !/^[a-z0-9-]+$/i.test(url.pathname.slice(company.pathname.length + 6))
    )
      continue
    const place = typeof job.location === 'string' ? job.location.trim() : ''
    jobs.push({ title: job.title.trim(), location: place, url: url.href })
  }
  return jobs
}
function atLocation(jobs: Vacancy[], location?: string) {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  return jobs.find(
    (job) => !location || (' ' + clean(job.location) + ' ').includes(' ' + clean(location) + ' '),
  )
}
export function listedVacancy(html: string, company: URL, location?: string) {
  return atLocation(boardListings(html, company), location)
}
const cache = new Map<string, { expires: number; jobs: Vacancy[] }>()
let retryAfter = 0
export async function checkVacancy(
  source: string,
  location: string | undefined,
  signal: AbortSignal,
  request = fetchApproved,
) {
  const company = new URL(source)
  if (
    company.origin !== 'https://www.ycombinator.com' ||
    !/^\/companies\/[a-z0-9-]+$/.test(company.pathname)
  )
    return
  const cached = cache.get(company.href)
  if (cached && cached.expires > Date.now()) return atLocation(cached.jobs, location)
  if (Date.now() < retryAfter) throw Error('Job board temporarily unavailable')
  const max = 1_500_000
  const response = await request(new URL(company.pathname + '/jobs', company), max, signal)
  if (response.status === 429) {
    const delay = response.headers.get('retry-after')
    const seconds =
      delay && /^\d+$/.test(delay) ? Number(delay) * 1000 : Date.parse(delay || '') - Date.now()
    retryAfter = Date.now() + Math.max(1000, Number.isFinite(seconds) ? seconds : 60000)
  }
  if (!response.ok) throw Error('Job board unavailable')
  const jobs = boardListings(await limited(response, max), company)
  cache.delete(company.href)
  if (cache.size >= 256) cache.delete(cache.keys().next().value!)
  cache.set(company.href, { expires: Date.now() + 600000, jobs })
  return atLocation(jobs, location)
}

export async function cityVacancies(
  city: string,
  role: RegExp,
  cityPattern: RegExp,
  signal: AbortSignal,
  request = fetchApproved,
) {
  const slug = city.trim().toLowerCase().replace(/\s+/g, '-')
  if (!/^[a-z][a-z-]{0,45}$/.test(slug)) return { rows: [], partial: false }
  const origin = 'https://www.ycombinator.com'
  const cityPath = '/jobs/location/' + slug
  async function read(path: string) {
    const response = await request(new URL(path, origin), 2_000_000, signal, undefined, true)
    if (!response.ok) throw Error('YC jobs directory unavailable')
    const state = pageState(parse(await limited(response, 2_000_000)))
    if (!state) throw Error('Unrecognized jobs page')
    const page = JSON.parse(state)
    if (page.component !== 'WaasJobListingsPage' || !Array.isArray(page.props?.jobPostings))
      throw Error('Unrecognized jobs directory')
    return page.props
  }
  const first = await read(cityPath)
  const pages = [first]
  const categories = Array.isArray(first.sidebarLinks) ? first.sidebarLinks : []
  const related = categories.find(
    (entry: unknown) =>
      Array.isArray(entry) &&
      typeof entry[0] === 'string' &&
      typeof entry[1] === 'string' &&
      /^\/jobs\/role\/[a-z-]+\/[a-z-]+$/.test(entry[1]) &&
      entry[1].endsWith('/' + slug) &&
      (role.test(entry[0]) ||
        (entry[0] === 'Software Engineer' && role.source.includes('engineer'))),
  )
  let partial = false
  if (related) {
    try {
      pages.push(await read(related[1]))
    } catch {
      partial = true
    }
  }
  const rows: {
    name: string
    url: string
    board: string
    title: string
    location: string
  }[] = []
  for (const page of pages)
    for (const j of page.jobPostings) {
      if (
        !j ||
        j.isIncomplete !== false ||
        !j.applyUrl ||
        typeof j.companyName !== 'string' ||
        !j.companyName.trim() ||
        typeof j.title !== 'string' ||
        !role.test(j.title) ||
        typeof j.location !== 'string' ||
        !cityPattern.test(j.location) ||
        typeof j.companyUrl !== 'string' ||
        !/^\/companies\/[a-z0-9-]+$/.test(j.companyUrl) ||
        typeof j.url !== 'string' ||
        !j.url.startsWith(j.companyUrl + '/jobs/') ||
        !/^[a-z0-9-]+$/i.test(j.url.slice(j.companyUrl.length + 6))
      )
        continue
      rows.push({
        name: j.companyName.trim(),
        title: j.title,
        location: j.location,
        url: origin + j.url,
        board: origin + j.companyUrl + '/jobs',
      })
    }
  return { rows, partial }
}
