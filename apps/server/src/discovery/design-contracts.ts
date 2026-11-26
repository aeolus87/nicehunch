import { parseFragment, type DefaultTreeAdapterMap } from 'parse5'
import { type FreelanceBrief } from './freelance-brief.js'
import { fetchApproved } from './fetch-approved.js'
import { limited } from './public-page.js'
import { applicationsClosed } from './wordpress-projects.js'
import type { Lead } from '../leads/lead.model.js'

// A bounded panel of employer-owned boards. Board IDs are discovery seeds;
// current vacancies, work arrangements and dates always come from the publisher.
const ashbyBoards = {
  midjourney: 'Midjourney',
  'nen-creative': 'Nen Creative',
  'dot-cards': 'dot.cards',
  legionhealth: 'Legion Health',
  'fwd-people': 'FWD People',
  'odyssey-growth-group': 'Odyssey Growth Group',
  omniscient: 'Omniscient',
  suno: 'Suno',
  acorns: 'Acorns',
  primer: 'Primer',
}
const ghBoards = ['velir', 'newtonresearch', 'iterativehealth']
type Listing = {
  title: string
  name: string
  location: string
  posted: string
  url: string
  applyUrl?: string
  remote: boolean
  contract: boolean
  description: string
  deadline?: string
}
export async function readJobBoard(url: URL, signal: AbortSignal) {
  const r = await fetchApproved(url, 4_000_000, signal)
  if (!r.ok) throw Error('Employer board unavailable')
  return JSON.parse(await limited(r, 4_000_000))
}
function plain(html: string) {
  function text(n: DefaultTreeAdapterMap['node']): string {
    return 'value' in n ? n.value : 'childNodes' in n ? n.childNodes.map(text).join(' ') : ''
  }
  return text(parseFragment(text(parseFragment(html))))
    .replace(/\s+/g, ' ')
    .trim()
}
function designTitle(title: string) {
  return (
    /\bdesigner\b/i.test(title) &&
    !/\b(?:curriculum|instructional|learning|floral|interior|mechanical|architectural|pipeline|network|pool|general application|trainer)\b/i.test(
      title,
    )
  )
}
export function designLead(listing: Listing, plan: FreelanceBrief, now: number): Lead | undefined {
  const { title, name, location, posted, url, description } = listing
  const age = now - Date.parse(posted)
  if (
    !name ||
    !designTitle(title) ||
    !listing.contract ||
    !(age >= 0) ||
    (!plan.open && age > 30 * 86400000)
  )
    return
  if (plan.remote && (!listing.remote || /\b(?:hybrid|on[- ]?site)\b/i.test(location))) return
  if (plan.web && !/\b(?:web|websites?|webflow|wordpress)\b/i.test(title)) return
  if (
    (listing.deadline && Date.parse(listing.deadline) <= now) ||
    applicationsClosed(description, now)
  )
    return
  if (
    /\b(?:join our (?:talent|freelance) (?:network|pool)|(?:no|without an?) (?:immediate|current) opening|for future (?:openings|opportunities) only)\b/i.test(
      description,
    )
  )
    return
  const email = description.match(
    /\b(?:apply (?:by email(?:ing)?|via email|at)|send (?:your )?(?:portfolio|application|resume) to)\s*[:–-]?\s*([\w.%+-]+@[\w.-]+\.[a-z]{2,})\b/i,
  )?.[1]
  if (plan.email && !email) return
  const restriction = description
    .split(/[.!?\n]/)
    .map((v) => v.trim())
    .find(
      (v) =>
        v.length < 220 &&
        /(?:remote candidates in|remote.*time zone|overlap with|must (?:reside|be based)|open to candidates (?:in|based))/i.test(
          v,
        ),
    )
  return {
    id: 'employer-job-' + new URL(url).pathname.split('/').filter(Boolean).join('-'),
    name,
    kind: 'Contract design opening',
    market: location,
    address: '',
    email,
    source: url,
    signal:
      title +
      ' · ' +
      location +
      ' · Employer posting published ' +
      posted.slice(0, 10) +
      '.' +
      (restriction ? ' ' + restriction + '.' : ''),
    checked: new Date(now).toISOString(),
    vacancy: { title, location, postedAt: posted, url: listing.applyUrl || url },
  }
}
export async function designContracts(
  plan: FreelanceBrief,
  signal: AbortSignal,
  load = readJobBoard,
  now = Date.now(),
) {
  const rows: Lead[] = [],
    warnings: string[] = []
  let screened = 0,
    failed = 0
  async function ashby(slug: string, name: string) {
    const data = await load(
      new URL('https://api.ashbyhq.com/posting-api/job-board/' + slug),
      signal,
    )
    for (const job of data.jobs) {
      screened++
      if (
        job?.isListed !== true ||
        typeof job.jobUrl !== 'string' ||
        typeof job.applyUrl !== 'string'
      )
        continue
      const u = new URL(job.jobUrl)
      if (
        u.origin !== 'https://jobs.ashbyhq.com' ||
        !u.pathname.startsWith('/' + slug + '/') ||
        job.applyUrl !== u.href + '/application'
      )
        continue
      const lead = designLead(
        {
          name,
          title: job.title,
          location: job.location,
          posted: job.publishedAt,
          applyUrl: job.applyUrl,
          url: u.href,
          contract: job.employmentType === 'Contract',
          remote: job.workplaceType === 'Remote' || (job.isRemote === true && !job.workplaceType),
          description: job.descriptionPlain || '',
        },
        plan,
        now,
      )
      if (lead) rows.push(lead)
    }
  }
  async function greenhouse(slug: string) {
    const base = new URL('https://boards-api.greenhouse.io/v1/boards/' + slug + '/jobs')
    const data = await load(base, signal)
    for (const job of data.jobs) {
      screened++
      if (
        !designTitle(job.title) ||
        !/\b(?:contract(?:or)?|freelance)\b/i.test(job.title) ||
        !Number.isSafeInteger(job.id)
      )
        continue
      const path = '/' + slug + '/jobs/' + job.id
      const u = new URL(job.absolute_url)
      if (
        !['job-boards.greenhouse.io', 'boards.greenhouse.io'].includes(u.hostname) ||
        u.protocol !== 'https:' ||
        u.pathname !== path
      )
        continue
      if (!plan.open && now - Date.parse(job.first_published) > 30 * 86400000) continue
      const detail = await load(new URL(base.href + '/' + job.id), signal)
      if (detail.id !== job.id || detail.absolute_url !== job.absolute_url || !detail.content)
        continue
      const lead = designLead(
        {
          name: detail.company_name,
          title: detail.title,
          location: detail.location.name,
          posted: detail.first_published,
          url: u.href,
          contract: /\b(?:contract(?:or)?|freelance)\b/i.test(detail.title),
          remote: /\bremote\b/i.test(detail.location.name),
          description: plain(detail.content),
          deadline: detail.application_deadline,
        },
        plan,
        now,
      )
      if (lead) rows.push(lead)
    }
  }
  async function lever(slug: string, name: string) {
    const jobs = await load(
      new URL('https://api.lever.co/v0/postings/' + slug + '?mode=json'),
      signal,
    )
    for (const job of jobs) {
      screened++
      if (!designTitle(job.text) || !Number.isFinite(job.createdAt) || !job.id) continue
      const source = 'https://jobs.lever.co/' + slug + '/' + job.id
      if (job.hostedUrl !== source || job.applyUrl !== source + '/apply') continue
      const commitment = job.categories?.commitment || ''
      const contract =
        /freelance|contract/i.test(commitment) ||
        (/\b(?:freelance|contract(?:or)?)\b/i.test(job.text) &&
          /\b(?:freelance|contract)\b/i.test(job.descriptionPlain || ''))
      const lead = designLead(
        {
          name,
          title: job.text,
          location: job.categories?.location || '',
          posted: new Date(job.createdAt).toISOString(),
          url: source,
          applyUrl: job.applyUrl,
          remote: job.workplaceType === 'remote',
          contract,
          description: job.descriptionPlain || '',
        },
        plan,
        now,
      )
      if (lead) rows.push(lead)
    }
  }
  const queue = [
    ...Object.entries(ashbyBoards).map(
      ([slug, name]) =>
        () =>
          ashby(slug, name),
    ),
    ...ghBoards.map((slug) => () => greenhouse(slug)),
    ...Object.entries({
      instrument: 'Instrument',
      hush: 'HUSH',
      baunfire: 'Baunfire',
      princeton10: 'Princeton10',
    }).map(
      ([slug, name]) =>
        () =>
          lever(slug, name),
    ),
  ]
  for (let i = 0; i < queue.length && !signal.aborted; i += 4) {
    const done = await Promise.allSettled(queue.slice(i, i + 4).map((run) => run()))
    failed += done.filter((r) => r.status === 'rejected').length
  }
  if (failed || signal.aborted) warnings.push('Some employer design boards could not be checked.')
  return { rows, screened, warnings }
}
