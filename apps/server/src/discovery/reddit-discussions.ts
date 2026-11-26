import { fetchApproved } from './fetch-approved.js'
import { limited } from './public-page.js'

async function index(path: string, params: Record<string, string>, signal: AbortSignal) {
  const url = new URL('/api/' + path, 'https://arctic-shift.photon-reddit.com')
  url.search = new URLSearchParams(params).toString()
  const res = await fetchApproved(url, 250000, signal)
  if (!res.ok) throw Error('Discussion index unavailable')
  const body = JSON.parse(await limited(res, 250000))
  if (!Array.isArray(body.data)) throw Error('Unreadable discussion index')
  return body.data as Record<string, unknown>[]
}

const wordsOf = (text: string) =>
  (text.toLowerCase().match(/[a-z0-9]+/g) || []).map((word) =>
    word.length > 3 && !word.endsWith('ss') ? word.replace(/s$/, '') : word,
  )

export function buyingRequest(title: string, topic: string) {
  const tokens = wordsOf(title)
  if (!wordsOf(topic).every((word) => tokens.includes(word))) return false
  const text = title.toLowerCase().replace(/’/g, "'")
  if (
    /\b(?:giveaway|for sale|review|affiliate|repair|fix|replacement parts?|survey|deals? i found)\b/.test(
      text,
    )
  )
    return false
  return (
    /\b(?:looking to buy|want to buy|where (?:can|should) i buy|(?:what|which) .{0,70}should i (?:buy|get)|(?:recommendations?|suggestions?) (?:for|on)|(?:help (?:me )?(?:choose|pick)|need (?:a |some )?recommendations?))\b/.test(
      text,
    ) ||
    (/\?/.test(text) && /^(?:what(?:'s| is| are) (?:the )?best |(?:best|cheapest) )/.test(text)) ||
    (/\b(?:looking for|help|choosing)\b/.test(text) &&
      /\bbudget\b|(?:under|below|up to)\s*[$£€]/.test(text))
  )
}

export async function indexedDiscussions(
  topic: string,
  signal: AbortSignal,
  read = index,
  now = Date.now(),
  buying = false,
) {
  const words = wordsOf(topic)
  const prefix = words.join('')
  if (!/^[a-z0-9]{2,21}$/.test(prefix)) return []
  let directoryUnavailable = false
  const communities = await read(
    'subreddits/search',
    { subreddit_prefix: prefix, limit: '4', fields: 'display_name', over18: 'false' },
    signal,
  ).catch((error) => {
    if (signal.aborted) throw error
    directoryUnavailable = true
    return []
  })
  const group =
    communities
      .map((c) => c.display_name)
      .find((n): n is string => typeof n === 'string' && wordsOf(n).join('') === prefix) ??
    (directoryUnavailable ? prefix : undefined)
  if (!group) return []
  const after = Math.floor(now / 1000) - 90 * 86400
  const query = {
    subreddit: group,
    limit: buying ? '75' : '25',
    sort: 'desc',
    fields: buying
      ? 'id,title,subreddit,created_utc,over_18,author'
      : 'id,title,subreddit,created_utc,over_18',
  }
  const posts = await read('posts/search', query, signal).catch((error) => {
    if (!buying || signal.aborted) throw error
    return read('posts/search', { ...query, limit: '25' }, signal)
  })
  if (
    directoryUnavailable &&
    !posts.some(
      (p) => typeof p.subreddit === 'string' && p.subreddit.toLowerCase() === group.toLowerCase(),
    )
  )
    throw Error('Reddit community unavailable')
  const seen = new Set<string>()
  const sources = []
  for (const p of posts) {
    if (
      typeof p.id !== 'string' ||
      !/^[a-z0-9]+$/.test(p.id) ||
      typeof p.subreddit !== 'string' ||
      p.subreddit.toLowerCase() !== group.toLowerCase() ||
      p.over_18 === true ||
      typeof p.title !== 'string' ||
      typeof p.created_utc !== 'number' ||
      p.created_utc < after ||
      p.created_utc > now / 1000
    )
      continue
    const title = p.title.trim()
    if (buying && !buyingRequest(title, topic)) continue
    const tokens = wordsOf(title)
    if (!words.every((w) => tokens.includes(w)) || seen.has(title.toLowerCase()) || seen.has(p.id))
      continue
    seen.add(title.toLowerCase())
    seen.add(p.id)
    sources.push({
      ...(buying &&
        typeof p.author === 'string' &&
        /^[a-z0-9_-]{2,24}$/i.test(p.author) &&
        !['automoderator', 'reddit'].includes(p.author.toLowerCase()) && {
          forumRequest: {
            title,
            forum: 'Reddit',
            author: p.author,
            postedAt: new Date(p.created_utc * 1000).toISOString(),
          },
        }),
      title,
      url: 'https://www.reddit.com/r/' + group + '/comments/' + p.id + '/',
      description:
        'r/' +
        group +
        ' · ' +
        new Date(p.created_utc * 1000).toISOString().slice(0, 10) +
        ' · Indexed by Arctic Shift',
    })
    if (sources.length === 10) break
  }
  return sources
}
