import { fetchApproved } from './fetch-approved.js'
import { limited } from './public-page.js'
import type { Lead } from '../leads/lead.model.js'

export function githubBrief(prompt: string) {
  const m = prompt
    .trim()
    .match(
      /^(?:(?:find|show)(?: me)? )?(?:(\d{1,2}) )?github org(?:ani[sz]ation)?s? in ([\p{L}][\p{L} .’-]{0,54}?)( with (?:a |an )?(?:public |published )?(?:business )?email)?[.!?]?$/iu,
    )
  if (!m || /\b(?:with|without|that|who|and|or|near|using|only)\b/i.test(m[2])) return
  return { city: m[2].trim(), limit: Math.max(1, Math.min(25, Number(m[1] || 10))), email: !!m[3] }
}

type Profile = {
  login?: string
  id?: number
  name?: string
  location?: string
  email?: string
  type?: string
}
export class GithubRateLimit extends Error {
  constructor() {
    super('GitHub’s public API rate limit was reached. Retry later.')
  }
}
const githubRetryAt = new Map<string, number>()
const profileCache = new Map<string, { expires: number; profile: Profile }>()
export async function readGithubApi(url: URL, signal: AbortSignal) {
  const isProfile = /^\/(users|orgs)\/[a-z0-9-]+$/i.test(url.pathname)
  const cached = isProfile && profileCache.get(url.href)
  if (cached && cached.expires > Date.now()) return cached.profile
  const bucket = url.pathname.startsWith('/search/') ? 'search' : 'core'
  if ((githubRetryAt.get(bucket) ?? 0) > Date.now()) throw new GithubRateLimit()
  const response = await fetchApproved(url, 300000, signal, undefined, true)
  if (!response.ok) {
    if (
      response.status === 429 ||
      (response.status === 403 && /rate limit/i.test(await limited(response, 12000)))
    ) {
      const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000
      githubRetryAt.set(bucket, Math.max(Date.now() + 60000, reset || 0))
      throw new GithubRateLimit()
    }
    throw Error('GitHub public API unavailable.')
  }
  const result = JSON.parse(await limited(response, 300000))
  if (isProfile && result?.id && result.login) {
    if (profileCache.size >= 200) profileCache.delete(profileCache.keys().next().value!)
    profileCache.set(url.href, { expires: Date.now() + 300000, profile: result })
  }
  return result
}

export async function githubOrganizations(
  plan: NonNullable<ReturnType<typeof githubBrief>>,
  signal: AbortSignal,
  read = readGithubApi,
) {
  const rows: Lead[] = [],
    warnings: string[] = []
  const seen = new Set<number>()
  let screened = 0
  try {
    const url = new URL('https://api.github.com/search/users')
    url.search = new URLSearchParams({
      q: 'type:org location:"' + plan.city + '"',
      per_page: '30',
    }).toString()
    const result = await read(url, signal)
    if (!Array.isArray(result.items)) throw Error('Invalid directory response')
    const candidates = (result.items as Profile[]).filter(
      (p) => p.type === 'Organization' && /^[a-z\d-]{1,39}$/i.test(p.login || ''),
    )
    for (let i = 0; i < candidates.length && rows.length < plan.limit; i += 4) {
      const batch = candidates.slice(i, i + 4)
      const profiles = await Promise.allSettled(
        batch.map((p) => read(new URL('https://api.github.com/orgs/' + p.login), signal)),
      )
      for (const [index, response] of profiles.entries()) {
        screened++
        if (response.status === 'rejected') {
          warnings.push(
            response.reason instanceof GithubRateLimit
              ? response.reason.message
              : 'Some public GitHub profiles were unavailable.',
          )
          continue
        }
        const p: Profile = response.value
        if (
          !p ||
          p.type !== 'Organization' ||
          !p.login ||
          p.login.toLowerCase() !== batch[index].login?.toLowerCase() ||
          !p.id ||
          seen.has(p.id)
        )
          continue
        if (
          !p.location
            ?.split(/[,;/|]/)
            .some((part) => part.trim().toLowerCase() === plan.city.toLowerCase())
        )
          continue
        const email = p.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email) ? p.email : undefined
        if (plan.email && !email) continue
        seen.add(p.id)
        if (rows.length < plan.limit)
          rows.push({
            id: 'github-org-' + p.id,
            name: p.name || p.login,
            kind: 'GitHub organization',
            market: p.location,
            address: '',
            email,
            source: 'https://github.com/' + p.login,
            signal: 'Organization location and contact fields from its public GitHub profile.',
            checked: new Date().toISOString(),
          })
      }
      if (
        profiles.every((r) => r.status === 'rejected') ||
        profiles.some((r) => r.status === 'rejected' && r.reason instanceof GithubRateLimit) ||
        signal.aborted
      )
        break
    }
    if (rows.length < plan.limit && result.total_count > candidates.length)
      warnings.push('First 30 GitHub search results checked at most.')
  } catch (error) {
    warnings.push(
      error instanceof GithubRateLimit ? error.message : 'GitHub organization search unavailable.',
    )
  }
  return {
    mode: 'web' as const,
    criteria: {
      market: plan.city,
      category: 'GitHub organization',
      contact: plan.email ? 'Email' : 'Any',
    },
    screened,
    rows,
    sources: [],
    warnings: [...new Set(warnings)],
  }
}
