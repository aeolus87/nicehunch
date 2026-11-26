import { designContracts } from './design-contracts.js'
import { buyerForums, forumBuyers } from './forum-buyers.js'
import { wordpressProjects } from './wordpress-projects.js'
import type { FreelanceBrief } from './freelance-brief.js'
import type { Lead } from '../leads/lead.model.js'

export async function freelanceSearch(
  plan: FreelanceBrief,
  signal: AbortSignal,
  forum = forumBuyers,
  projects = wordpressProjects,
  designs = designContracts,
) {
  const options = { limit: plan.limit, email: plan.email, freelance: plan }
  const batches = await Promise.allSettled([
    forum({ sources: buyerForums, ...options }, signal),
    projects(options, signal),
    ...(plan.service === 'design' ? [designs(plan, signal)] : []),
  ])
  const warnings: string[] = [],
    candidates: Lead[] = []
  let screened = 0
  for (const [i, b] of batches.entries()) {
    if (b.status === 'rejected') {
      warnings.push(
        ['Public forums', 'WordPress Jobs', 'Employer design boards'][i] + ' did not finish.',
      )
      continue
    }
    screened += b.value.screened
    warnings.push(...b.value.warnings)
    candidates.push(...b.value.rows)
  }
  const date = (r: Lead) => Date.parse(r.forumRequest?.postedAt || r.vacancy?.postedAt || '') || 0
  candidates.sort((a, b) => date(b) - date(a) || a.id.localeCompare(b.id))
  const sources = new Set<string>(),
    emails = new Set<string>(),
    rows: Lead[] = []
  for (const r of candidates) {
    const email = r.email?.trim().toLowerCase()
    if (sources.has(r.source) || (email && emails.has(email))) continue
    sources.add(r.source)
    if (email) emails.add(email)
    rows.push(r)
    if (rows.length === plan.limit) break
  }
  return {
    mode: 'web' as const,
    criteria: {
      category: [plan.remote ? 'Remote' : '', 'freelance', plan.service || '', 'projects']
        .filter(Boolean)
        .join(' ')
        .trim(),
      market: '',
      contact: plan.email ? 'Email' : 'Project posting',
    },
    requested: plan.limit,
    ...(!plan.open && plan.service === 'design' && rows.length < plan.limit
      ? {
          expandedBrief: [
            'Find',
            plan.limit,
            'open',
            plan.remote ? 'remote' : '',
            'freelance',
            plan.web ? 'web' : '',
            'design projects',
            plan.email ? 'with a public email' : '',
          ]
            .filter(Boolean)
            .join(' '),
        }
      : {}),
    screened,
    rows,
    warnings,
    sources: rows.map((r) => ({
      url: r.source,
      title: r.forumRequest?.title || r.vacancy?.title || r.name,
      description: r.signal,
    })),
  }
}
