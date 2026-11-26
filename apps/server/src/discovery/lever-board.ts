import { readJobBoard } from './design-contracts.js'
import type { Lead } from '../leads/lead.model.js'

export function leverBoardBrief(prompt: string) {
  const match =
    /^(?:find|show|list)(?: me)?(?: (\d{1,2}))? (?:open |published )?(?:jobs|openings|vacancies|postings) (?:on|at|from) https:\/\/(jobs(?:\.eu)?\.lever\.co)\/([a-z0-9][a-z0-9_-]{0,79})\/?(?: in ([\p{L}\p{N}][\p{L}\p{N} .,'()-]{0,79}))?[.!?]?$/iu.exec(
      prompt.trim(),
    )
  if (!match) return
  const limit = Number(match[1] || 10)
  if (limit < 1 || limit > 50) return
  return {
    limit,
    host: match[2].toLowerCase(),
    board: match[3],
    location: match[4]?.trim().replace(/[.!?]$/, ''),
  }
}

export async function leverOpenings(
  plan: NonNullable<ReturnType<typeof leverBoardBrief>>,
  signal: AbortSignal,
  read = readJobBoard,
) {
  const rows: Lead[] = [],
    warnings: string[] = []
  let screened = 0
  const url = new URL('https://' + plan.host.replace(/^jobs/, 'api') + '/v0/postings/' + plan.board)
  url.search = new URLSearchParams({ mode: 'json', limit: String(plan.limit) }).toString()
  if (plan.location) url.searchParams.set('location', plan.location)
  const seen = new Set<string>()
  try {
    const jobs = await read(url, signal)
    if (!Array.isArray(jobs)) throw Error()
    for (const job of jobs) {
      screened++
      if (
        !job ||
        typeof job.id !== 'string' ||
        !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(job.id) ||
        typeof job.text !== 'string' ||
        !job.text.trim() ||
        seen.has(job.id)
      )
        continue
      const source = 'https://' + plan.host + '/' + plan.board + '/' + job.id
      if (job.hostedUrl !== source || job.applyUrl !== source + '/apply') continue
      const primary = typeof job.categories?.location === 'string' ? job.categories.location : ''
      const locations = Array.isArray(job.categories?.allLocations)
        ? job.categories.allLocations
        : []
      const location = plan.location
        ? [primary, ...locations].find(
            (place) =>
              typeof place === 'string' && place.toLowerCase() === plan.location!.toLowerCase(),
          )
        : primary
      if (plan.location && !location) continue
      const timestamp = new Date(job.createdAt)
      const postedAt =
        typeof job.createdAt === 'number' && Number.isFinite(timestamp.getTime())
          ? timestamp.toISOString()
          : undefined
      seen.add(job.id)
      rows.push({
        id:
          'employer-job-' +
          (plan.host === 'jobs.eu.lever.co' ? 'eu-' : '') +
          plan.board +
          '-' +
          job.id,
        name: plan.board,
        kind: 'Published job opening',
        market: location,
        address: '',
        source,
        checked: new Date().toISOString(),
        signal: [job.text, job.categories?.team, job.workplaceType].filter(Boolean).join(' · '),
        vacancy: { title: job.text, location, url: job.applyUrl, ...(postedAt && { postedAt }) },
      })
      if (rows.length === plan.limit) break
    }
  } catch {
    warnings.push('The public Lever board could not be read.')
  }
  const watchlistReady = !warnings.length
  if (rows.length < plan.limit)
    warnings.push('Found ' + rows.length + ' of ' + plan.limit + ' requested openings.')
  return {
    mode: 'web' as const,
    criteria: {
      category: 'Published job openings',
      market: plan.location || plan.board,
      contact: 'Application link',
    },
    requested: plan.limit,
    rows,
    screened,
    warnings,
    watchlistReady,
    sources: rows.map((r) => ({ title: r.vacancy!.title, url: r.source, description: r.signal })),
  }
}
