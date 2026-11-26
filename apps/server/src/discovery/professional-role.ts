import { individualEmail } from './contact.js'
import { createHash } from 'node:crypto'
import type { Lead } from '../leads/lead.model.js'

export function professionalRole(brief: string) {
  const text = brief
    .trim()
    .replace(/^(?:find|show)(?: me)? (?:the |a |an )?/i, '')
    .replace(/[?.!]$/, '')
    .replace(/\s+with (?:an? )?(?:public |published |work )*email$/i, '')
  const match = text.match(/^([\p{L}& -]{2,65}?)\s+(?:at|for|of)\s+([\p{L}\p{N}& .'’-]{2,85})$/iu)
  if (
    !match ||
    !/\b(?:manager|director|head|president|controller|officer|lead|partner|engineer)\b/i.test(
      match[1],
    ) ||
    /\b(?:with|who|which|including|whose|must|need|find|and)\b/i.test(text)
  )
    return
  return { role: match[1].trim(), company: match[2].replace(/\s+utility company$/i, '').trim() }
}
// Accept a professional-profile title only when it explicitly associates the name,
// role and employer. Search snippets about a job opening cannot establish employment.
export function roleMatches(
  plan: NonNullable<ReturnType<typeof professionalRole>>,
  hits: { title: string; url: string }[],
): Lead[] {
  const rows: Lead[] = [],
    seen = new Set<string>()
  const normal = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  for (const hit of hits) {
    const url = new URL(hit.url)
    if (
      !/^(?:[a-z]{2,3}\.)?linkedin\.com$/.test(url.hostname) ||
      !/^\/in\/[\w%-]+\/?$/.test(url.pathname)
    )
      continue
    const title = hit.title.replace(/\s*[|·-]\s*LinkedIn\s*$/i, '')
    const parts = title.split(/\s+[-–—|]\s+/)
    const name = parts.shift()?.trim(),
      description = parts.join(' ')
    if (!name || !/^[\p{Lu}][\p{L}'’.-]*(?:\s+[\p{Lu}][\p{L}'’.-]*){1,4}$/u.test(name)) continue
    const role = normal(plan.role),
      company = normal(plan.company)
    if (
      ![' at ', ' ', ' for ', ' chez '].some(
        (join) => normal(description) === role + join + company,
      )
    )
      continue
    const source = 'https://www.linkedin.com' + url.pathname.replace(/\/$/, '') + '/'
    if (seen.has(source)) continue
    seen.add(source)
    rows.push({
      id: 'profile-' + createHash('sha256').update(source).digest('hex').slice(0, 24),
      name,
      kind: plan.role + ' at ' + plan.company,
      signal: hit.title,
      source,
      market: '',
      address: '',
      checked: new Date().toISOString(),
    })
  }
  return rows
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function words(value: string) {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

// Resolve graph references within one publisher document. Never combine an
// employer from one profile with a name or direct contact from another.
export function publishedRoleMatches(
  plan: NonNullable<ReturnType<typeof professionalRole>>,
  metadata: unknown[],
  source: URL,
): Lead[] {
  const nodes: Record<string, unknown>[] = []
  const pending: unknown[] = [...metadata]
  while (pending.length && nodes.length < 2000) {
    const value = pending.pop()
    if (Array.isArray(value)) {
      pending.push(...value.slice(0, 2000))
      continue
    }
    if (!record(value)) continue
    nodes.push(value)
    for (const item of Object.values(value))
      if (item && typeof item === 'object') pending.push(item)
  }
  const byId = new Map(
    nodes.filter((n) => typeof n['@id'] === 'string' && n.name).map((n) => [n['@id'], n]),
  )
  const rows: Lead[] = []
  for (const n of nodes) {
    const types = Array.isArray(n['@type']) ? n['@type'] : [n['@type']]
    if (
      !types.some((t) => t === 'Person' || t === 'https://schema.org/Person') ||
      typeof n.name !== 'string' ||
      !n.name.trim()
    )
      continue
    if (typeof n.jobTitle !== 'string' || words(n.jobTitle) !== words(plan.role)) continue
    const employers = Array.isArray(n.worksFor) ? n.worksFor : [n.worksFor]
    const fits = employers.some((e) => {
      const employer = record(e) ? (e.name ?? byId.get(e['@id'])?.name) : e
      return typeof employer === 'string' && words(employer) === words(plan.company)
    })
    if (!fits) continue
    rows.push({
      id:
        'role-' +
        createHash('sha256')
          .update([words(n.name), words(plan.company), words(plan.role)].join('|'))
          .digest('hex')
          .slice(0, 24),
      name: n.name.trim(),
      kind: plan.role + ' at ' + plan.company,
      email: typeof n.email === 'string' ? individualEmail(n.name, n.email) : undefined,
      market: '',
      address: '',
      source: source.href,
      signal: 'Publisher identifies ' + n.name + ' as ' + n.jobTitle + ' at ' + plan.company + '.',
      checked: new Date().toISOString(),
    })
  }
  return rows
}
