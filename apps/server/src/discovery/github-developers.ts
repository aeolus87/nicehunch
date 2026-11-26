import { declaredAuthorContact, publicDeveloperEmail } from './github-author-contact.js'
import { GithubRateLimit, readGithubApi } from './github-organizations.js'
import type { Lead } from '../leads/lead.model.js'

export function developerBrief(prompt: string) {
  const match =
    /^(?:find|show)(?: me)?(?: (\d{1,2}))? (?:developers (?:who own|with)|owners of) (rust|python|javascript|typescript|go|ruby|java|swift|kotlin|csharp|c#|c\+\+|php|scala) ([a-z0-9]+(?:[ -][a-z0-9]+){0,4}) (?:projects|repositories|repos) on github( with (?:a |an )?(?:public |published )?email)?[.!?]?$/i.exec(
      prompt.trim(),
    )
  if (!match || /\b(?:with|without|and|or|in|over|under|from)\b/i.test(match[3])) return
  const limit = Number(match[1] ?? 10)
  if (!limit || limit > 25) return
  return {
    limit,
    language: match[2].toLowerCase().replace(/^csharp$/, 'c#'),
    topic: match[3].toLowerCase().replace(/ /g, '-'),
    email: !!match[4],
  }
}

type Repository = {
  name: string
  owner: { login: string; id: number; type: string }
  html_url: string
  topics: string[]
  language: string
  fork: boolean
  archived: boolean
  disabled: boolean
}

export async function githubDevelopers(
  plan: NonNullable<ReturnType<typeof developerBrief>>,
  signal: AbortSignal,
  read = readGithubApi,
  publishedContact = declaredAuthorContact,
) {
  const rows: Lead[] = []
  const sources: { url: string; title: string; description: string }[] = []
  const warnings = new Set<string>()
  const owners = new Map<number, Repository>()
  let screened = 0
  try {
    const url = new URL('https://api.github.com/search/repositories')
    url.search = new URLSearchParams({
      q:
        'language:' +
        plan.language +
        ' topic:' +
        plan.topic +
        ' fork:false archived:false is:public',
      per_page: '30',
      sort: 'stars',
      order: 'desc',
    }).toString()
    const result = await read(url, signal)
    if (!Array.isArray(result.items)) throw Error()
    if (result.incomplete_results) warnings.add('GitHub returned an incomplete repository search.')
    for (const repo of result.items as Repository[]) {
      screened++
      const owner = repo?.owner
      if (
        owner?.type !== 'User' ||
        !Number.isSafeInteger(owner.id) ||
        !/^[a-z\d-]{1,39}$/i.test(owner.login) ||
        !/^[\w.-]+$/.test(repo.name) ||
        repo.html_url !== 'https://github.com/' + owner.login + '/' + repo.name ||
        repo.fork !== false ||
        repo.archived !== false ||
        repo.disabled !== false ||
        repo.language?.toLowerCase() !== plan.language ||
        !Array.isArray(repo.topics) ||
        !repo.topics.includes(plan.topic)
      )
        continue
      if (!owners.has(owner.id)) owners.set(owner.id, repo)
    }
    const projects = [...owners.values()]
    for (let i = 0; i < projects.length && rows.length < plan.limit && !signal.aborted; i += 4) {
      const batch = projects.slice(i, i + 4)
      const profiles = await Promise.allSettled(
        batch.map(async (repo) => {
          const profile = await read(
            new URL('https://api.github.com/users/' + repo.owner.login),
            signal,
          )
          if (
            !profile ||
            profile.type !== 'User' ||
            profile.id !== repo.owner.id ||
            profile.login !== repo.owner.login ||
            profile.html_url !== 'https://github.com/' + repo.owner.login
          )
            return
          const contact =
            plan.email && !publicDeveloperEmail(profile.email)
              ? await publishedContact(profile, repo.name, plan.language, signal).catch(
                  () => undefined,
                )
              : undefined
          return {
            profile,
            email: publicDeveloperEmail(profile.email) ?? contact?.email,
            contactSource: contact?.source,
          }
        }),
      )
      for (const [index, response] of profiles.entries()) {
        if (response.status === 'rejected') {
          warnings.add(
            response.reason instanceof GithubRateLimit
              ? response.reason.message
              : 'Some public GitHub profiles were unavailable.',
          )
          continue
        }
        if (!response.value) continue
        const { profile, email, contactSource } = response.value,
          repo = batch[index]
        if ((plan.email && !email) || rows.length >= plan.limit) continue
        const signalText =
          'Owns ' +
          repo.name +
          ' on GitHub. Primary language: ' +
          repo.language +
          '. Topic: ' +
          plan.topic +
          '.'
        if (contactSource)
          sources.push({
            url: contactSource,
            title: repo.name + ' · published author contact',
            description: 'Package author name matches the GitHub owner.',
          })
        rows.push({
          id: 'github-user-' + profile.id,
          name: profile.name?.trim() || profile.login,
          kind: 'GitHub project owner',
          market: profile.location || '',
          address: '',
          email,
          source: contactSource || profile.html_url,
          directory: repo.html_url,
          signal: signalText,
          checked: new Date().toISOString(),
        })
        sources.push({
          url: repo.html_url,
          title: repo.owner.login + '/' + repo.name,
          description: signalText,
        })
      }
      if (profiles.some((p) => p.status === 'rejected' && p.reason instanceof GithubRateLimit))
        break
    }
  } catch (error) {
    warnings.add(
      error instanceof GithubRateLimit
        ? error.message
        : 'Public GitHub repository search was unavailable.',
    )
  }
  const watchlistReady = !warnings.size && !signal.aborted
  if (rows.length < plan.limit)
    warnings.add(
      'Found ' +
        rows.length +
        ' of ' +
        plan.limit +
        ' requested owners across ' +
        screened +
        ' repository results.',
    )
  return {
    mode: 'web' as const,
    criteria: {
      market: 'GitHub',
      category: 'GitHub project owners',
      contact: plan.email ? 'Email' : 'Public profile',
    },
    requested: plan.limit,
    rows,
    sources,
    screened,
    watchlistReady,
    warnings: [...warnings],
  }
}
