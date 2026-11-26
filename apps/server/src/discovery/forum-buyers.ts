import { fitsFreelance, type FreelanceBrief } from './freelance-brief.js'
import { parseFragment, type DefaultTreeAdapterMap } from 'parse5'
import { fetchApproved } from './fetch-approved.js'
import { limited } from './public-page.js'
import type { Lead } from '../leads/lead.model.js'

const forums = {
  three: {
    name: 'three.js forum',
    origin: 'https://discourse.threejs.org',
    category: 'jobs/9',
    id: 9,
  },
  discourse: {
    name: 'Discourse Marketplace',
    origin: 'https://meta.discourse.org',
    category: 'marketplace/14',
    id: 14,
  },
} as const
export const buyerForums = Object.values(forums)

type ForumPlan = { limit: number; sources: typeof buyerForums; term?: string; email: boolean }
export function forumBuyerBrief(prompt: string): ForumPlan | undefined {
  const m = prompt
    .trim()
    .match(
      /^(?:find|show)(?: me)?(?: (\d{1,2}))? recent buyer requests(?: on (?:the )?(three\.js forum|discourse marketplace|public forums))?(?: for (?:a |an )?([a-z][a-z0-9 .+#-]{1,45}?))?(?: with a public (email))?[.!?]?$/i,
    )
  if (!m || /\b(?:and|or|with|without|near|in|only)\b/i.test(m[3] || '')) return
  const source = m[2]?.toLowerCase()
  return {
    limit: Math.max(1, Math.min(20, Number(m[1] || 5))),
    sources:
      source === 'three.js forum'
        ? [forums.three]
        : source === 'discourse marketplace'
          ? [forums.discourse]
          : buyerForums,
    term: m[3]?.trim().toLowerCase(),
    email: !!m[4],
  }
}
type Topic = {
  id: number
  category_id: number
  title: string
  slug: string
  created_at: string
  closed: boolean
  archived: boolean
  visible: boolean
}
type Post = {
  post_number: number
  post_type: number
  username: string
  user_id: number
  name?: string
  cooked: string
  hidden?: boolean
  deleted_at?: string
}
type Thread = Topic & { post_stream: { posts: Post[] } }
async function readForum(url: URL, signal: AbortSignal) {
  const response = await fetchApproved(url, 2_000_000, signal)
  if (!response.ok) throw Error('Forum unavailable')
  return JSON.parse(await limited(response, 2_000_000))
}
function postText(html: string) {
  function text(n: DefaultTreeAdapterMap['node']): string {
    if ('value' in n) return n.value
    if (
      'tagName' in n &&
      ['blockquote', 'aside', 'script', 'style', 'code', 'pre'].includes(n.tagName)
    )
      return ''
    return 'childNodes' in n ? n.childNodes.map(text).join(' ') : ''
  }
  return text(parseFragment(html)).replace(/\s+/g, ' ').trim()
}
function eligible(t: Topic, category: number, now: number) {
  const age = now - Date.parse(t.created_at)
  return (
    t.category_id === category &&
    t.closed === false &&
    t.archived === false &&
    t.visible !== false &&
    Number.isSafeInteger(t.id) &&
    age >= 0 &&
    age <= 30 * 86400000 &&
    typeof t.title === 'string' &&
    !/\b(?:for hire|available for (?:hire|work)|offering my|about the .+ category|unpaid|no upfront pay|revenue share|equity only|position filled)\b/i.test(
      t.title,
    )
  )
}
// Bind the request to the author. A seller saying "if you're looking for a
// developer" is advertising their own services.
const hiring =
  /(?:(?:^|[.!?:]\s+)(?:looking for|seeking|accepting bids|hiring|need (?:a|an))|\b(?:i(?:['’]?m| am)?|we(?:['’]?re| are)?|our (?:team|company) is)\s+(?:(?:currently|actively|urgently)\s+)?(?:looking for|seeking|hiring|need (?:a|an)|want to hire|accepting bids))\b/i
const closed =
  /\b(?:no longer (?:looking|hiring|available)|(?:position|role|job|gig|project) (?:has been |is )?(?:filled|closed)|found (?:our|the right|a) (?:developer|designer|freelancer)|no upfront pay|unpaid|equity[- ]only|revenue[- ]share|no promises.{0,50}how much or when)\b/i
export async function forumBuyers(
  plan: NonNullable<ReturnType<typeof forumBuyerBrief>> & { freelance?: FreelanceBrief },
  signal: AbortSignal,
  read = readForum,
  now = Date.now(),
) {
  const rows: Lead[] = [],
    warnings: string[] = [],
    seen = new Set<string>()
  let screened = 0
  // Each board gets the same search allowance, including when another board is slow.
  const batches = await Promise.all(
    plan.sources.map(async (forum) => {
      const matches: (Lead & { forumRequest: NonNullable<Lead['forumRequest']> })[] = []
      try {
        const listing = await read(new URL('/c/' + forum.category + '.json', forum.origin), signal)
        const topics: Topic[] = listing.topic_list.topics
        screened += topics.length
        const candidates = topics.filter((t) => eligible(t, forum.id, now)).slice(0, 16)
        let unavailable = 0
        for (
          let i = 0;
          i < candidates.length && matches.length < plan.limit && !signal.aborted;
          i += 4
        ) {
          const group = await Promise.all(
            candidates.slice(i, i + 4).map(async (summary) => {
              try {
                const t: Thread = await read(
                  new URL('/t/' + summary.id + '.json', forum.origin),
                  signal,
                )
                if (
                  t.id !== summary.id ||
                  !eligible(t, forum.id, now) ||
                  !/^[a-z0-9_-]+$/i.test(t.slug)
                )
                  return
                const posts = t.post_stream.posts
                const first = posts.find(
                  (p) => p.post_number === 1 && p.post_type === 1 && !p.hidden && !p.deleted_at,
                )
                if (!first?.cooked || !first.username) return
                const body = postText(first.cooked),
                  message = t.title + ' ' + body
                if (
                  !hiring.test(body) ||
                  closed.test(message) ||
                  /\b(?:looking for|seeking) (?:a |an |my next )?(?:job|work|opportunit(?:y|ies)|clients)\b/i.test(
                    message,
                  )
                )
                  return
                if (
                  posts.some(
                    (p) =>
                      p.post_number !== 1 &&
                      p.user_id === first.user_id &&
                      !p.hidden &&
                      !p.deleted_at &&
                      closed.test(postText(p.cooked)),
                  )
                )
                  return
                if (plan.freelance && !fitsFreelance(plan.freelance, t.title, body, '', false))
                  return
                if (plan.term && !message.toLowerCase().includes(plan.term)) return
                const email = body.match(
                  /\b(?:e-?mail|contact|reach|send|apply|write)(?: (?:us|me|at|via|to|your|application|cv|resume)){0,5}[\s:–-]+([\w.%+-]+@[\w.-]+\.[a-z]{2,})\b/i,
                )?.[1]
                if (plan.email && !email) return
                const source = forum.origin + '/t/' + t.slug + '/' + t.id
                return {
                  id: 'forum-' + new URL(forum.origin).hostname + '-' + t.id,
                  name: first.name?.trim() || first.username,
                  kind: 'Buyer request',
                  market: '',
                  address: '',
                  email,
                  source,
                  signal:
                    t.title +
                    ' · Posted ' +
                    t.created_at.slice(0, 10) +
                    ' by @' +
                    first.username +
                    ' on ' +
                    forum.name +
                    '.',
                  checked: new Date(now).toISOString(),
                  forumRequest: {
                    title: t.title,
                    postedAt: t.created_at,
                    forum: forum.name,
                    author: first.username,
                  },
                } satisfies Lead
              } catch {
                unavailable++
                return
              }
            }),
          )
          for (const row of group) if (row) matches.push(row)
        }
        if (unavailable || signal.aborted)
          warnings.push('Some ' + forum.name + ' posts could not be checked.')
      } catch {
        warnings.push(forum.name + ' could not be searched.')
      }
      return matches
    }),
  )
  for (const row of batches
    .flat()
    .sort((a, b) => Date.parse(b.forumRequest.postedAt) - Date.parse(a.forumRequest.postedAt))) {
    const buyer = row.forumRequest.forum + '|' + row.forumRequest.author.toLowerCase()
    if (seen.has(buyer)) continue
    seen.add(buyer)
    rows.push(row)
    if (rows.length === plan.limit) break
  }
  return {
    mode: 'web' as const,
    criteria: {
      market: '',
      category: 'Public forum buyer requests · past 30 days',
      contact: plan.email ? 'Email' : 'Forum post',
    },
    rows,
    screened,
    warnings,
    sources: rows.map((r) => ({
      title: r.forumRequest!.title,
      url: r.source,
      description: r.signal,
    })),
  }
}
