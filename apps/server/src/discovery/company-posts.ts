import { socialAccount } from '@briefavane/core'
import { fetchApproved } from './fetch-approved.js'
import { limited } from './public-page.js'
import type { Lead } from '../leads/lead.model.js'

export function companyPostsBrief(prompt: string) {
  const match =
    /^(?:find|show|monitor)(?: me)? (?:(\d{1,2}) )?(?:recent |latest )?bluesky posts (?:from|by) ([a-z0-9.-]+)(?: mentioning ["“]([^"”\n]{1,100})["”])?[!?]?$/i.exec(
      prompt.trim().replace(/\.$/, ''),
    )
  if (!match) return
  const account = socialAccount('https://bsky.app/profile/' + match[2].toLowerCase())
  if (!account || !Number(match[1] ?? 5) || (match[3] && !match[3].trim())) return
  return {
    ...(match[3] && { phrase: match[3].trim().toLowerCase() }),
    domain: account.handle,
    limit: Math.min(50, Number(match[1] ?? 5)),
  }
}
type Entry = {
  reason?: unknown
  post?: {
    likeCount?: number
    replyCount?: number
    uri?: string
    author?: { did?: string; handle?: string; labels?: { val?: string }[] }
    labels?: { val?: string }[]
    record?: { $type?: string; text?: string; createdAt?: string; reply?: unknown; embed?: unknown }
  }
}
export async function readBluesky(url: URL, signal: AbortSignal) {
  const response = await fetchApproved(url, 1_500_000, signal)
  if (!response.ok) {
    if (response.status === 400 && url.pathname.endsWith('resolveHandle')) {
      const data = JSON.parse(await limited(response, 8000))
      if (data.error === 'InvalidRequest' && data.message === 'Unable to resolve handle')
        return { did: null }
    }
    throw Error('Public Bluesky lookup unavailable.')
  }
  return JSON.parse(await limited(response, 1_500_000))
}
export async function companyPosts(
  plan: NonNullable<ReturnType<typeof companyPostsBrief>>,
  signal: AbortSignal,
  lookup = readBluesky,
  now = Date.now(),
  includeMediaOnly = false,
) {
  const sources: {
    url: string
    title: string
    description: string
    date: string
    interactions?: number
  }[] = []
  const warnings: string[] = []
  const seen = new Set<string>()
  let screened = 0
  try {
    const resolve = new URL('https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle')
    resolve.searchParams.set('handle', plan.domain)
    const { did } = await lookup(resolve, signal)
    if (did === null) throw Error('Unresolved handle')
    if (typeof did !== 'string' || !/^did:(?:plc:[a-z2-7]{24}|web:[a-z0-9.-]+)$/.test(did))
      throw Error()
    const feed = new URL('https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed')
    feed.search = new URLSearchParams({
      actor: did,
      filter: 'posts_no_replies',
      limit: '50',
    }).toString()
    for (let i = 0; i < 3 && sources.length < plan.limit; i++) {
      const data = await lookup(feed, signal)
      if (!Array.isArray(data.feed)) throw Error()
      for (const entry of data.feed as Entry[]) {
        screened++
        const post = entry?.post,
          record = post?.record
        if (
          entry?.reason ||
          !post ||
          post.author?.did !== did ||
          post.author?.handle !== plan.domain ||
          record?.$type !== 'app.bsky.feed.post' ||
          record.reply ||
          typeof record.text !== 'string' ||
          (!record.text.trim() && !(includeMediaOnly && record.embed)) ||
          (plan.phrase && !record.text.toLowerCase().includes(plan.phrase)) ||
          typeof record.createdAt !== 'string'
        )
          continue
        if (
          [...(post.labels ?? []), ...(post.author?.labels ?? [])].some((l) =>
            ['!hide', '!warn', '!no-unauthenticated'].includes(l.val ?? ''),
          )
        )
          continue
        const prefix = 'at://' + did + '/app.bsky.feed.post/'
        if (typeof post.uri !== 'string' || !post.uri.startsWith(prefix)) continue
        const key = post.uri.slice(prefix.length)
        const age = now - Date.parse(record.createdAt)
        if (
          !/^[a-zA-Z0-9._~:-]{1,512}$/.test(key) ||
          key === '.' ||
          key === '..' ||
          seen.has(key) ||
          !Number.isFinite(age) ||
          age < 0 ||
          age > 90 * 86400000
        )
          continue
        seen.add(key)
        sources.push({
          url: 'https://bsky.app/profile/' + did + '/post/' + key,
          title: record.text.trim().split('\n')[0].slice(0, 160) || 'Media post',
          description: plan.domain + ' · ' + record.createdAt.slice(0, 10),
          date: record.createdAt,
          ...(Number.isSafeInteger(post.likeCount) &&
          Number.isSafeInteger(post.replyCount) &&
          post.likeCount! >= 0 &&
          post.replyCount! >= 0
            ? { interactions: post.likeCount! + post.replyCount! }
            : {}),
        })
        if (sources.length >= plan.limit) break
      }
      if (
        typeof data.cursor !== 'string' ||
        !data.cursor ||
        data.cursor === feed.searchParams.get('cursor')
      )
        break
      feed.searchParams.set('cursor', data.cursor)
    }
  } catch (error) {
    warnings.push(
      error instanceof Error && error.message === 'Unresolved handle'
        ? 'Bluesky could not resolve the exact handle ' + plan.domain + '.'
        : 'Could not complete the public Bluesky lookup for ' + plan.domain + '.',
    )
  }
  return {
    mode: 'web' as const,
    criteria: { market: plan.domain, category: 'Company Bluesky posts', contact: 'Any' },
    rows: [] as Lead[],
    sources: sources.sort((a, b) => Date.parse(b.date) - Date.parse(a.date)),
    screened,
    warnings,
  }
}
