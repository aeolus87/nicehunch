import { hnDiscussions } from './hacker-news.js'
import { indexedDiscussions } from './reddit-discussions.js'
import type { Lead } from '../leads/lead.model.js'

export function socialBuyerBrief(prompt: string) {
  const match =
    /^(?:find|show)(?: me)?(?: (\d{1,2}))? (?:recent )?(?:buying|purchase) requests for (.{2,90}?)(?: on (?:reddit and hacker news|hacker news and reddit))?[.!?]?$/i.exec(
      prompt.trim(),
    )
  if (!match || /\b(?:with|posted since|from|only|on reddit|on hacker news)\b/i.test(match[2]))
    return
  return { topic: match[2].trim(), limit: Math.min(50, Math.max(1, Number(match[1] || 10))) }
}
// Only public source rows enter this bounded, process-local cache. A successful
// empty refresh supersedes an older nonempty snapshot for the same query.
type SourceSnapshot = { checked: number; rows: Lead[] }
const publicSnapshots = new Map<string, SourceSnapshot>()
const fallbackAge = 15 * 60_000

export async function socialBuyers(
  plan: NonNullable<ReturnType<typeof socialBuyerBrief>>,
  signal: AbortSignal,
  reddit = indexedDiscussions,
  hn = hnDiscussions,
  now = Date.now(),
  snapshots = publicSnapshots,
) {
  const [first, second] = await Promise.allSettled([
    reddit(plan.topic, signal, undefined, now, true),
    hn({ ...plan, recent: true, buying: true }, signal, undefined, now),
  ])
  const warnings: string[] = []
  const redditRows: Lead[] = []
  if (first.status === 'fulfilled') {
    for (const post of first.value) {
      if (!post.forumRequest) continue
      redditRows.push({
        id: 'reddit-buyer-' + post.url.split('/').at(-2),
        name: post.forumRequest.author,
        kind: 'Public buying request',
        address: '',
        market: '',
        source: post.url,
        checked: new Date(now).toISOString(),
        signal: post.title,
        forumRequest: post.forumRequest,
      })
    }
  } else warnings.push('Reddit search could not finish.')
  const hnRows = second.status === 'fulfilled' ? second.value.rows : []
  if (second.status === 'fulfilled') warnings.push(...second.value.warnings)
  else warnings.push('Hacker News search could not finish.')

  const candidates: Lead[] = []
  const fallbackIDs = new Map<string, Set<string>>()
  function include(forum: string, live: Lead[], complete: boolean) {
    candidates.push(...live)
    const key = JSON.stringify([forum, plan.topic.trim().toLowerCase(), plan.limit])
    const previous = snapshots.get(key)
    if (complete) {
      if (previous && previous.checked > now) return
      snapshots.delete(key)
      snapshots.set(key, { checked: now, rows: structuredClone(live) })
      if (snapshots.size > 64) snapshots.delete(snapshots.keys().next().value!)
      return
    }
    if (!previous || now < previous.checked || now - previous.checked > fallbackAge) return
    const seen = new Set(live.map((row) => row.id))
    const fallback = previous.rows.filter(
      (row) => !seen.has(row.id) && Date.parse(row.forumRequest!.postedAt) >= now - 90 * 86400000,
    )
    if (!fallback.length) return
    candidates.push(...structuredClone(fallback))
    fallbackIDs.set(forum, new Set(fallback.map((row) => row.id)))
  }
  include('Reddit', redditRows, first.status === 'fulfilled')
  include('Hacker News', hnRows, second.status === 'fulfilled' && !second.value.warnings.length)
  const identities = new Set<string>()
  const rows = candidates
    .sort((a, b) => Date.parse(b.forumRequest!.postedAt) - Date.parse(a.forumRequest!.postedAt))
    .filter((row) => {
      const key = row.forumRequest!.forum + '|' + row.name.toLowerCase()
      if (identities.has(key)) return false
      identities.add(key)
      return true
    })
    .slice(0, plan.limit)
  const cachedSources = [...fallbackIDs].flatMap(([forum, ids]) => {
    const visible = rows.filter((row) => ids.has(row.id))
    if (!visible.length) return []
    const checked = visible[0].checked
    warnings.push(forum + ' results include public posts last checked at ' + checked + '.')
    return [{ forum, checked, posts: visible.length }]
  })
  return {
    mode: 'web' as const,
    criteria: {
      market: '',
      category: 'Public buying requests · past 90 days',
      contact: 'Forum post',
    },
    rows,
    screened: redditRows.length + hnRows.length,
    ...(cachedSources.length && { cachedSources }),
    warnings,
    sources: rows.map((r) => ({
      title: r.signal,
      url: r.source,
      description: r.forumRequest!.forum + ' · ' + r.forumRequest!.postedAt.slice(0, 10),
    })),
  }
}
