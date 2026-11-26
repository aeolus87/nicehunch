import { fitsFreelance, type FreelanceBrief } from './freelance-brief.js'
import { parse, type DefaultTreeAdapterMap } from 'parse5'
import { fetchApproved } from './fetch-approved.js'
import { limited } from './public-page.js'
import type { Lead } from '../leads/lead.model.js'
type Node = DefaultTreeAdapterMap['node']
const origin = 'https://jobs.wordpress.net'
const attr = (n: Node, k: string) =>
  'attrs' in n ? n.attrs.find((a) => a.name === k)?.value || '' : ''
const cls = (n: Node, c: string) => attr(n, 'class').split(/\s+/).includes(c)
function text(n: Node): string {
  return ('value' in n ? n.value : 'childNodes' in n ? n.childNodes.map(text).join(' ') : '')
    .replace(/\s+/g, ' ')
    .trim()
}
function select(n: Node, test: (v: Node) => boolean): Node[] {
  if (test(n)) return [n]
  return 'childNodes' in n ? n.childNodes.flatMap((c) => select(c, test)) : []
}
async function read(url: URL, signal: AbortSignal) {
  const r = await fetchApproved(url, 1_000_000, signal)
  if (!r.ok) throw Error('Project board unavailable')
  return parse(await limited(r, 1_000_000))
}
export function applicationsClosed(body: string, now: number) {
  if (
    /\b(?:applications? (?:are |have )?(?:now )?closed|no longer (?:accepting applications|hiring)|(?:role|position|project) (?:has been |is )?filled)\b/i.test(
      body,
    )
  )
    return true
  const deadline =
    /\b(?:e-?mail by|apply by|submit (?:your )?(?:application|quote|proposal|bid)s? by|application deadline(?: is)?|applications? (?:are )?due(?: by)?)\s*[:–-]?\s*((?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2})/gi
  return [...body.matchAll(deadline)].some((m) => {
    const day = /^\d{4}-/.test(m[1]) ? Date.parse(m[1] + 'T00:00:00Z') : Date.parse(m[1] + ' UTC')
    return Number.isFinite(day) && now >= day + 86400000
  })
}
export function wordpressProjectBrief(prompt: string) {
  const m = prompt
    .trim()
    .match(
      /^(?:find|show)(?: me)?(?: (\d{1,2}))? recent wordpress projects(?: with a public (email))?[.!?]?$/i,
    )
  if (m) return { limit: Math.max(1, Math.min(20, Number(m[1] || 5))), email: !!m[2] }
}
export async function wordpressProjects(
  plan: NonNullable<ReturnType<typeof wordpressProjectBrief>> & { freelance?: FreelanceBrief },
  signal: AbortSignal,
  load = read,
  now = Date.now(),
) {
  const rows: Lead[] = [],
    warnings: string[] = [],
    seen = new Set<string>()
  let screened = 0
  try {
    const home = await load(new URL(origin), signal)
    const cards = select(home, (n) => cls(n, 'job-card'))
    screened = cards.length
    const urls = new Set<string>()
    for (const card of cards) {
      if (!select(card, (n) => cls(n, 'job-card__meta')).some((n) => /\bProject\b/i.test(text(n))))
        continue
      const href = attr(card, 'href')
      if (/^https:\/\/jobs\.wordpress\.net\/job\/[a-z0-9-]+\/$/.test(href)) urls.add(href)
    }
    const projects = [...urls].slice(0, 40)
    for (let i = 0; i < projects.length && rows.length < plan.limit && !signal.aborted; i += 4) {
      const results = await Promise.allSettled(
        projects.slice(i, i + 4).map(async (source) => {
          const page = await load(new URL(source), signal)
          const detail = select(page, (n) => cls(n, 'job-detail'))[0]
          if (!detail) return
          const fields = new Map<string, string>()
          for (const row of select(detail, (n) => cls(n, 'job-sidebar__detail'))) {
            const key = select(row, (n) => cls(n, 'job-sidebar__detail-label'))[0],
              value = select(row, (n) => cls(n, 'job-sidebar__detail-value'))[0]
            if (key && value) fields.set(text(key), text(value))
          }
          const name = fields.get('Company'),
            date = select(detail, (n) => cls(n, 'published'))[0],
            heading = select(detail, (n) => 'tagName' in n && n.tagName === 'h1')[0]
          if (fields.get('Job Type') !== 'Project' || !name || !date || !heading) return
          const postedAt = attr(date, 'datetime'),
            age = now - Date.parse(postedAt)
          if (!(age >= 0 && age <= 30 * 86400000)) return
          const description = select(detail, (n) => cls(n, 'job-detail__body'))[0]
          if (!description || applicationsClosed(text(description), now)) return
          if (
            plan.freelance &&
            !fitsFreelance(
              plan.freelance,
              text(heading),
              text(description),
              fields.get('Location') || '',
              true,
            )
          )
            return
          const apply = select(
            detail,
            (n) => 'tagName' in n && n.tagName === 'a' && /^apply via email$/i.test(text(n)),
          )[0]
          const email = apply
            ? attr(apply, 'href').match(
                /^mailto:([^\s?@<>]+@[^\s?@<>]+\.[a-z]{2,})(?:\?.*)?$/i,
              )?.[1]
            : undefined
          if (plan.email && !email) return
          const title = text(heading),
            budget = fields.get('Budget')
          return {
            id: 'wordpress-project-' + new URL(source).pathname.split('/')[2],
            name,
            kind: 'Freelance project',
            market: fields.get('Location') || '',
            address: '',
            source,
            email,
            checked: new Date(now).toISOString(),
            vacancy: { title, postedAt, location: fields.get('Location') || '', url: source },
            signal:
              title +
              ' · Posted ' +
              postedAt.slice(0, 10) +
              (budget ? ' · Published budget ' + budget : '') +
              '.',
          } satisfies Lead
        }),
      )
      for (const result of results) {
        if (result.status === 'rejected') {
          if (!warnings.length) warnings.push('Some WordPress project pages were unavailable.')
          continue
        }
        const row = result.value
        if (!row || seen.has(row.name.toLowerCase()) || rows.length >= plan.limit) continue
        seen.add(row.name.toLowerCase())
        rows.push(row)
      }
    }
    if (signal.aborted || projects.length < urls.size)
      warnings.push('Only part of the project board was checked.')
  } catch {
    warnings.push('WordPress Jobs could not be searched.')
  }
  return {
    mode: 'web' as const,
    criteria: {
      market: '',
      category: 'WordPress projects · past 30 days',
      contact: plan.email ? 'Email' : 'Project posting',
    },
    screened,
    rows,
    warnings,
    sources: rows.map((r) => ({ title: r.vacancy!.title, url: r.source, description: r.signal })),
  }
}
