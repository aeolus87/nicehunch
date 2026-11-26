import { cityVacancies } from './startup-vacancy.js'
import { createHash } from 'node:crypto'
import { parseFragment, type DefaultTreeAdapterMap } from 'parse5'
import { buyingRequest } from './reddit-discussions.js'
import { fetchApproved } from './fetch-approved.js'
import { limited } from './public-page.js'
import type { Lead } from '../leads/lead.model.js'

export function hiringPostBrief(prompt: string) {
  const match = prompt
    .trim()
    .match(
      /^(?:find|show)(?: me)?(?: (\d{1,2}))? (?:hacker news|HN) hiring posts(?: mentioning ([\w+#.-]+(?: [\w+#.-]+){0,3}?))?(?: with (?:a |an )?(?:public |published )?(email))?[.!?]?$/i,
    )
  if (!match || /\b(?:with|and|or|without|in|only)\b/i.test(match[2] || '')) return
  return {
    limit: Math.max(1, Math.min(50, Number(match[1] || 10))),
    term: match[2],
    email: !!match[3],
  }
}
const softwareRole =
  /\b(?:(?:software|back[- ]?end|front[- ]?end|full[- ]?stack|product|mobile) (?:engineers?|developers?|engineering)|(?:java|typescript|python|ruby|golang) developers?)\b/i
const cityAliases: Record<string, string[]> = {
  'new york': ['New York', 'NYC', 'New York City'],
  'san francisco': ['San Francisco', 'SF'],
}
function employerNameKey(name: string) {
  return name
    .toLowerCase()
    .replace(/\s*\(yc [^)]+\)/i, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}
export function hiringEmployerBrief(prompt: string) {
  let text = prompt
    .trim()
    .replace(/[.!?]+$/, '')
    .replace(/\s+/g, ' ')
  const contact =
    /(?: with|[.,;]? (?:include|including|provide)) (?:an? )?(?:(?:public|published) )?email(?: address)?$/i.exec(
      text,
    )
  if (contact) text = text.slice(0, contact.index)
  const trailingCount = /[?.;] (?:give|show) me (\d{1,2})$/i.exec(text)
  if (trailingCount) text = text.slice(0, trailingCount.index)
  const intro = /^(?:(?:find|show|list|get)(?: me)?|which)(?: (\d{1,2}))? /i.exec(text)
  if (!intro || (intro[1] && trailingCount)) return
  const limit = Number(intro[1] ?? trailingCount?.[1] ?? 10)
  if (!limit || limit > 50) return

  const clauses = text
    .slice(intro[0].length)
    .split(/ (?:that are |who are |are )?(?:currently )?(?:hiring|looking for|recruiting) /i)
  if (clauses.length !== 2) return
  const organization = /^(?:(.+?) )?(?:companies|employers|businesses)(?: in (.+))?$/i.exec(
    clauses[0],
  )
  const vacancy =
    /^((?:[a-z][a-z-]* ){0,4}(?:engineer|manager|developer|scientist|designer|director|analyst|researcher|specialist|executive|coordinator|accountant|recruiter|architect|technician))s?(?: in (.+))?$/i.exec(
      clauses[1],
    )
  if (!organization || !vacancy) return
  const locations = [organization[1], organization[2], vacancy[2]].filter((v): v is string => !!v)
  const city = locations[0]
  if (
    locations.length !== 1 ||
    !/^[\p{L}][\p{L} .'’-]{0,44}$/u.test(city) ||
    /\b(?:and|or|with|without|remote|near|who|that|only|except|excluding|within|include|hiring|currently)\b/i.test(
      city,
    )
  )
    return
  const role = vacancy[1].toLowerCase()
  if (/\b(?:and|or|with|without|only|remote|except|near)\b/i.test(role)) return
  return { limit, city, role, email: !!contact, term: undefined }
}

type Hit = {
  objectID: string
  title?: string
  author: string
  created_at: string
  parent_id?: number
  comment_text?: string
}
async function fetchHits(params: URLSearchParams, signal: AbortSignal): Promise<Hit[]> {
  const url = new URL('https://hn.algolia.com/api/v1/search_by_date')
  url.search = params.toString()
  const response = await fetchApproved(url, 2_000_000, signal)
  if (!response.ok) throw Error('Hacker News search unavailable')
  const result = JSON.parse(await limited(response, 2_000_000))
  if (!Array.isArray(result.hits)) throw Error('Invalid search response')
  return result.hits
}
function listingText(html: string) {
  const parts: string[] = []
  function visit(node: DefaultTreeAdapterMap['node']) {
    if ('value' in node) parts.push(node.value)
    if ('tagName' in node) {
      if (['style', 'script', 'template'].includes(node.tagName)) return
      if (['p', 'br', 'div', 'li'].includes(node.tagName)) parts.push('\n')
    }
    if ('childNodes' in node) node.childNodes.forEach(visit)
  }
  visit(parseFragment(html))
  return parts.join('').trim()
}
function advertisedBodyRole(body: string, role: RegExp) {
  const lines = body
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  let inRoleList = false
  for (const line of lines) {
    if (/^(?:we(?: are|'re|’re) )?hiring (?:for|these roles|the following roles):$/i.test(line)) {
      inRoleList = true
      continue
    }
    const bullet = inRoleList && /^[*•-]\s/.test(line)
    if (!bullet) inRoleList = false
    const opening = bullet
      ? line.replace(/https?:\/\/\S+/gi, '').slice(0, 130)
      : line.match(
          /\bwe(?: are|'re|’re) hiring ((?:(?:our|first|a|an|dedicated|senior|junior|staff|founding|experienced|principal) ){0,5}[^.!?;:\n]{1,85})/i,
        )?.[1]
    const match = opening && role.exec(opening)
    if (
      opening &&
      match &&
      (bullet || match.index <= 35) &&
      !/\b(?:in|based|located|outside)\b/i.test(opening) &&
      !/\b(?:work with|support|manage|alongside|experience|former|previously|used to)\b/i.test(
        opening,
      )
    )
      return true
  }
  return false
}
export async function hiringPosts(
  plan: NonNullable<ReturnType<typeof hiringPostBrief> | ReturnType<typeof hiringEmployerBrief>>,
  signal: AbortSignal,
  read = fetchHits,
  now = Date.now(),
) {
  const rows: Lead[] = [],
    warnings: string[] = []
  const employer = 'city' in plan ? plan : undefined
  const rolePattern =
    employer?.role === 'software engineer'
      ? softwareRole
      : employer && new RegExp('\\b' + employer.role + 's?\\b', 'i')
  const cities = employer ? (cityAliases[employer.city.toLowerCase()] ?? [employer.city]) : []
  const cityPattern = cities.length
    ? new RegExp(
        '(?:^|[^a-z])(?:' +
          cities.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') +
          ')(?=$|[^a-z])',
        'i',
      )
    : undefined
  const seen = new Set<string>()
  let screened = 0
  try {
    const threads = await read(
      new URLSearchParams({ tags: 'story,author_whoishiring', hitsPerPage: '8' }),
      signal,
    )
    const thread = threads.find(
      (t) =>
        t.author === 'whoishiring' &&
        /^Ask HN: Who is hiring\? \([^)]+\)$/i.test(t.title || '') &&
        /^\d+$/.test(t.objectID) &&
        Date.parse(t.created_at) <= now &&
        now - Date.parse(t.created_at) <= 40 * 86400000,
    )
    if (!thread) throw Error('No recent official hiring thread found.')
    const term = plan.term?.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const mentions = term && new RegExp('(?:^|[^a-z0-9])' + term + '(?=$|[^a-z0-9])', 'i')
    for (let page = 0; page < 6 && rows.length < plan.limit; page++) {
      const hits = await read(
        new URLSearchParams({
          tags: 'comment,story_' + thread.objectID,
          hitsPerPage: '100',
          page: String(page),
          ...(plan.term && { query: plan.term }),
        }),
        signal,
      )
      for (const hit of hits) {
        if (
          String(hit.parent_id) !== thread.objectID ||
          !hit.comment_text ||
          !/^\d+$/.test(hit.objectID)
        )
          continue
        screened++
        const text = listingText(hit.comment_text)
        const header = text.split('\n')[0].trim()
        const [name, ...details] = header.split(/\s*\|\s*/).map((x) =>
          x
            .trim()
            .replace(/^[*_]+|[*_]+$/g, '')
            .trim(),
        )
        if (
          !details.length ||
          !name ||
          name.length > 90 ||
          /^https?:|^(?:seeking|looking for work|early.stage startup|confidential|stealth(?: startup)?|hiring)\b/i.test(
            name,
          ) ||
          (mentions && !mentions.test(text)) ||
          (employer &&
            ((!details.some((part) => rolePattern!.test(part)) &&
              !advertisedBodyRole(text.slice(header.length), rolePattern!)) ||
              !details.some(
                (part) =>
                  !/^https?:/i.test(part) &&
                  cityPattern!.test(part) &&
                  !/\b(?:clients|customers|headquarters|outside|excluding|except)\b/i.test(part),
              )))
        )
          continue
        const addresses = [...text.matchAll(/[\w.%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)]
        const email = addresses.find((match) => {
          if (/@(?:example\.|localhost)|^(?:privacy|abuse|no-?reply|test)@/i.test(match[0]))
            return false
          if (!employer) return true
          const before = text.slice(Math.max(0, match.index - 95), match.index)
          return (
            !/\b(?:do not|don't|don’t|never)\s+(?:contact|e-?mail|write to)[^.!?\n]*$/i.test(
              before,
            ) &&
            (/\b(?:apply|send|submit|e-?mail|reach out|contact)\b[^.!?\n]{0,65}$/i.test(before) ||
              /^(?:careers?|recruiting|jobs|hiring)@/i.test(match[0]))
          )
        })?.[0]
        if (plan.email && !email) continue
        const originalNameKey = name.toLowerCase().replace(/\W+/g, ' ').trim()
        const key = employer ? employerNameKey(name) : originalNameKey
        if (!key || seen.has(key)) continue
        seen.add(key)
        rows.push({
          id: employer
            ? 'hn-employer-' +
              createHash('sha256').update(originalNameKey).digest('hex').slice(0, 24)
            : 'hn-hiring-' + hit.objectID,
          name,
          kind: 'Public hiring post',
          market: employer?.city ?? '',
          address: '',
          email,
          source: 'https://news.ycombinator.com/item?id=' + hit.objectID,
          signal:
            header.slice(0, 350) +
            ' · Posted ' +
            hit.created_at.slice(0, 10) +
            (plan.term ? ' · Mentions ' + plan.term : '') +
            (email ? '. Contact published in a hiring post.' : '.'),
          checked: new Date(now).toISOString(),
        })
        if (rows.length === plan.limit) break
      }
      if (hits.length < 100) break
    }
  } catch {
    warnings.push('Could not finish reading the current Hacker News hiring thread.')
  }
  if (employer && !plan.email && rows.length < plan.limit) {
    try {
      const cityResult = await cityVacancies(employer.city, rolePattern!, cityPattern!, signal)
      const openings = cityResult.rows
      if (cityResult.partial) warnings.push('Some YC city listings could not be checked.')
      for (const job of openings) {
        const key = employerNameKey(job.name)
        if (!key || seen.has(key)) continue
        seen.add(key)
        rows.push({
          id: 'hn-employer-' + createHash('sha256').update(key).digest('hex').slice(0, 24),
          name: job.name,
          kind: 'Employer with a published opening',
          market: employer.city,
          address: '',
          source: job.url,
          directory: job.board,
          signal: job.title + ' · ' + job.location,
          checked: new Date(now).toISOString(),
          vacancy: { title: job.title, location: job.location, url: job.url },
        })
        if (rows.length === plan.limit) break
      }
    } catch {
      warnings.push('The public YC jobs directory could not be checked.')
    }
  }
  const watchlistReady = warnings.length === 0 && !signal.aborted
  if (employer && rows.length < plan.limit)
    warnings.push(
      'Found ' +
        rows.length +
        ' of ' +
        plan.limit +
        (plan.email
          ? ' requested employers in the current hiring thread.'
          : ' requested employers in the public hiring sources checked.'),
    )
  return {
    mode: 'web' as const,
    ...(employer && { requested: plan.limit, watchlistReady }),
    criteria: {
      market: employer?.city ?? '',
      category: employer ? 'Hiring employers' : 'Hacker News hiring posts',
      contact: plan.email ? 'Email' : 'Any',
    },
    screened,
    rows,
    sources: employer
      ? rows.map((row) => ({ url: row.source, title: row.name, description: row.signal }))
      : [],
    warnings,
  }
}

export function hnDiscussionBrief(prompt: string) {
  const match =
    /^(?:find|show)(?: me)?(?: (\d{1,2}))? (recent )?(?:hacker news|hn) (posts about|buying requests for) (.{2,90}?)[.!?]?$/i.exec(
      prompt.trim(),
    )
  if (
    !match ||
    /\b(?:with (?:a |an )?(?:public |published )?(?:phone|email)|posted (?:since|after)|in the (?:last|past))\b/i.test(
      match[4],
    )
  )
    return
  return {
    limit: Math.min(50, Math.max(1, Number(match[1] || 10))),
    recent: !!match[2],
    buying: match[3].toLowerCase().startsWith('buying'),
    topic: match[4].trim(),
  }
}

export async function hnDiscussions(
  plan: NonNullable<ReturnType<typeof hnDiscussionBrief>>,
  signal: AbortSignal,
  read = fetchHits,
  now = Date.now(),
) {
  const words = (s: string) =>
    (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map((w) =>
      w.length > 3 && !w.endsWith('ss') ? w.replace(/s$/, '') : w,
    )
  const phrase = words(plan.topic).join(' ')
  const cutoff = plan.recent ? now - 90 * 86400000 : 0
  const sources: { title: string; url: string; description: string }[] = []
  const rows: Lead[] = [],
    warnings: string[] = []
  const seen = new Set<string>(),
    authors = new Set<string>()
  let screened = 0
  try {
    for (let page = 0; page < 3 && phrase && sources.length < plan.limit; page++) {
      const hits = await read(
        new URLSearchParams({
          tags: plan.buying ? 'ask_hn' : 'story',
          query: plan.topic,
          hitsPerPage: '50',
          page: String(page),
          ...(plan.recent && { numericFilters: 'created_at_i>=' + Math.ceil(cutoff / 1000) }),
        }),
        signal,
      )
      for (const hit of hits) {
        screened++
        if (
          !/^\d+$/.test(hit.objectID) ||
          seen.has(hit.objectID) ||
          !hit.title ||
          !hit.author ||
          hit.author === '[deleted]'
        )
          continue
        const date = Date.parse(hit.created_at)
        if (!Number.isFinite(date) || date < cutoff || date > now) continue
        const title = listingText(hit.title)
        if (!(' ' + words(title).join(' ') + ' ').includes(' ' + phrase + ' ')) continue
        const author = hit.author.toLowerCase()
        if (
          plan.buying &&
          (authors.has(author) || !buyingRequest(title.replace(/^ask hn:\s*/i, ''), plan.topic))
        )
          continue
        seen.add(hit.objectID)
        const url = 'https://news.ycombinator.com/item?id=' + hit.objectID
        const description = hit.author + ' · ' + hit.created_at.slice(0, 10)
        sources.push({ title, url, description })
        if (plan.buying) {
          authors.add(author)
          rows.push({
            id: 'hn-buyer-' + hit.objectID,
            name: hit.author,
            kind: 'Public buying request',
            source: url,
            market: '',
            address: '',
            checked: new Date(now).toISOString(),
            signal: title,
            forumRequest: {
              title,
              forum: 'Hacker News',
              author: hit.author,
              postedAt: hit.created_at,
            },
          })
        }
        if (sources.length >= plan.limit) break
      }
      if (hits.length < 50) break
    }
  } catch {
    warnings.push('Hacker News search could not finish.')
  }
  return {
    mode: 'web' as const,
    criteria: {
      market: '',
      category:
        'Hacker News ' +
        (plan.buying ? 'buying requests' : 'discussions') +
        (plan.recent ? ' · past 90 days' : ''),
      contact: plan.buying ? 'Forum post' : 'Any',
    },
    sources,
    rows,
    screened,
    warnings,
  }
}
