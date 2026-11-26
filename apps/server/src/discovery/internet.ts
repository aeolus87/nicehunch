import { leverBoardBrief, leverOpenings } from './lever-board.js'
import { crossPlatformCreators } from './creator-directories.js'
import { creatorNicheBrief, discoverCreators } from './creator-niche.js'
import { creatorBrief, screenCreators } from './creator-screen.js'
import { proposalBrief, proposalBuyers } from './proposal-buyers.js'
import { companyPosts, companyPostsBrief } from './company-posts.js'
import { domainContactBrief, domainContacts } from './domain-contacts.js'
import { companyReleases, employerAnnouncements } from './company-releases.js'
import { socialBuyerBrief, socialBuyers } from './social-buyers.js'
import { indexedDiscussions, buyingRequest } from './reddit-discussions.js'
import {
  batchMailboxBrief,
  findBatchMailboxes,
  tradeDirectoryMailbox,
  namedMailboxBrief,
  findNamedMailbox,
  productContactBrief,
  productContacts,
  pressContacts,
} from './product-contacts.js'
import { blueskyBrief, searchBluesky } from './bluesky.js'
import { freelanceBrief } from './freelance-brief.js'
import { freelanceSearch } from './freelance-search.js'
import { wordpressProjectBrief, wordpressProjects } from './wordpress-projects.js'
import { forumBuyerBrief, forumBuyers } from './forum-buyers.js'
import { tenderBrief, searchTenders } from './nyc-tenders.js'
import {
  hnDiscussionBrief,
  hnDiscussions,
  hiringEmployerBrief,
  hiringPostBrief,
  hiringPosts,
} from './hacker-news.js'
import { freightPhoneBrief, freightPhones } from './freight-staff.js'
import { sectorStaffBrief, sectorStaff } from './sector-staff.js'
import { startupBrief, searchStartups } from './startup-directory.js'
import { companyBrief, searchCompanies } from './company-register.js'
import { practiceBrief, searchPractices } from './practice-search.js'
import { staffBrief, searchStaff, searchIndexedStaff } from './staff-directory.js'
import { developerBrief, githubDevelopers } from './github-developers.js'
import { githubBrief, githubOrganizations } from './github-organizations.js'
import { parse, type DefaultTreeAdapterMap } from 'parse5'
import { professionalRole, roleMatches, publishedRoleMatches } from './professional-role.js'
import { placeBrief, searchLocalDirectories } from './world-places.js'
import { publisherReader } from './contact.js'
import { planQueries, reviewSources, findOrganizationContacts } from './research-agent.js'
import { lookup } from './website-batch.js'
import { publicUrl, limited } from './public-page.js'
import { fetchApproved } from './fetch-approved.js'
import { leadershipBrief, lookupLeadership } from './leadership.js'
import { meetsContact, requestedContact } from '@briefavane/core'
import type { Lead } from '../leads/lead.model.js'

type Source = { title: string; url: string; description: string }
type Node = DefaultTreeAdapterMap['node']
function nodeText(n: Node): string {
  return 'value' in n ? n.value : 'childNodes' in n ? n.childNodes.map(nodeText).join('') : ''
}
function cleanXml(s: string) {
  return nodeText(parse(s.replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1')))
    .replace(/\s+/g, ' ')
    .trim()
}
async function feed(url: URL, signal: AbortSignal): Promise<Source[]> {
  const response = await fetchApproved(url, 600000, signal)
  if (!response.ok) throw Error('News unavailable')
  const xml = await limited(response, 600000)
  if (!xml.includes('<rss')) throw Error('Unreadable news results')
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 10).map(([, item]) => {
    const title = cleanXml(item.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '')
    const link = cleanXml(item.match(/<link>([\s\S]*?)<\/link>/)?.[1] ?? '')
    const description = cleanXml(
      item.match(/<description>([\s\S]*?)<\/description>/)?.[1] ?? '',
    ).slice(0, 1000)
    return { title, url: link, description }
  })
}
async function news(query: string, signal: AbortSignal) {
  const url = new URL('https://news.google.com/rss/search')
  url.searchParams.set('q', query)
  url.searchParams.set('hl', 'en-US')
  url.searchParams.set('gl', 'US')
  url.searchParams.set('ceid', 'US:en')
  return feed(url, signal)
}
export async function searchWeb(
  query: string,
  signal: AbortSignal,
  primary = lookup,
  fallback = feed,
) {
  try {
    const hits = await primary(query, AbortSignal.any([signal, AbortSignal.timeout(8500)]), 'ALL')
    if (hits.length) return hits
  } catch {
    /* A failed primary source can still be recovered by the fallback. */
  }
  signal.throwIfAborted()
  const url = new URL('https://www.bing.com/search')
  url.search = new URLSearchParams({ format: 'rss', q: query }).toString()
  const hits = await fallback(url, signal)
  const tokens = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])].filter(
    (t) => !['the', 'and', 'for', 'from', 'with', 'that', 'who', 'has', 'are'].includes(t),
  )
  return hits.filter(
    (h) =>
      tokens.filter((t) => (h.title + ' ' + h.description).toLowerCase().includes(t)).length >=
      Math.min(tokens.length, Math.max(2, Math.ceil(tokens.length * 0.4))),
  )
}
export function discoveryQuery(brief: string) {
  return brief
    .replace(/^(?:please\s+)?(?:find|show|give)(?:\s+me)?\s+(?:\d+\s+)?/i, '')
    .replace(/\b(?:potential|suitable)\s+/gi, '')
    .replace(
      /\b(?:I want to|I need to|in the|that are|who are|would like to|find me|find suitable)\b/gi,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .replace(/[.!?]+$/, '')
    .trim()
}
export function organizationQuery(brief: string) {
  if (
    !/\b(?:organizations?|sponsors?|companies|employers?)\b/i.test(brief) ||
    !/\b(?:person|people|decision[ -]?makers?|contacts?|directors?|heads?|managers?)\b/i.test(brief)
  )
    return
  const [scope] = brief.split(
    /,?\s+with (?:a |an )?(?:named |current )?(?:person|contact|director|manager)|[.!?]\s+(?:find|identify|include) (?:me )?(?:the )?(?:decision|contact|person)/i,
  )
  return discoveryQuery(scope)
    .replace(/[-–]/g, ' ')
    .replace(
      /\b(?:one|two|three|four|five|ten|twenty|distinct|organizations?|companies|that|publicly|area|a|an|in|who|for)\b/gi,
      ' ',
    )
    .replace(/\bsponsored\b/gi, 'sponsors')
    .replace(/\s+/g, ' ')
    .trim()
}
export function researchBrief(prompt: string, deepStaff = false) {
  return internetSearch(
    prompt,
    searchWeb,
    news,
    lookupLeadership,
    searchLocalDirectories,
    publisherReader,
    deepStaff,
  )
}

export async function internetSearch(
  input: string,
  web = searchWeb,
  headlines = news,
  leadership = lookupLeadership,
  places = searchLocalDirectories,
  readPublisher = publisherReader,
  deepStaff = false,
  discussions = indexedDiscussions,
) {
  const prompt = input
    .trim()
    .replace(
      /^(?:please\s+)?(?:(?:could|can|would) you\s+)?(?:please\s+)?(?=(?:find|show|get|search|look up|monitor)\b)/i,
      '',
    )
  const hiringEmployers = hiringEmployerBrief(prompt)
  if (hiringEmployers) return hiringPosts(hiringEmployers, AbortSignal.timeout(20000))
  const board = leverBoardBrief(prompt)
  if (board) return leverOpenings(board, AbortSignal.timeout(15000))
  const proposal = proposalBrief(prompt)
  if (proposal) return proposalBuyers(proposal, AbortSignal.timeout(20000))
  const niche = creatorNicheBrief(prompt)
  if (niche)
    return niche.anyPlatform || niche.mastodonOnly
      ? crossPlatformCreators(niche, AbortSignal.timeout(24000))
      : discoverCreators(niche, AbortSignal.timeout(24000))
  const creators = creatorBrief(prompt)
  if (creators) return screenCreators(creators, AbortSignal.timeout(15000))
  const posts = companyPostsBrief(prompt)
  if (posts) return companyPosts(posts, AbortSignal.timeout(15000))
  const domains = domainContactBrief(prompt)
  if (domains) return domainContacts(domains, AbortSignal.timeout(24000), readPublisher)
  const releaseBrief =
    /^(?:find|show)(?: me)? (?:recent |latest )?(?:company announcements|press releases) (?:for|from) ((?:[a-z0-9-]+\.)+[a-z]{2,})[.!?]?$/i.exec(
      prompt,
    )
  if (releaseBrief) {
    const host = releaseBrief[1].toLowerCase()
    const warnings: string[] = []
    const signal = AbortSignal.timeout(14000)
    const wire = await companyReleases(host, signal, readPublisher).catch(() => undefined)
    const official = wire?.length
      ? []
      : await employerAnnouncements(host, signal, readPublisher).catch(() => undefined)
    if (!wire && !official) warnings.push('Company announcement sources unavailable.')
    const sources = wire?.length ? wire : (official ?? [])
    return {
      mode: 'web' as const,
      criteria: { market: host, category: 'Company announcements', contact: 'Any' },
      rows: [] as Lead[],
      screened: sources.length,
      sources,
      warnings,
    }
  }
  const batch = batchMailboxBrief(prompt)
  if (batch) return findBatchMailboxes(batch, AbortSignal.timeout(32000), readPublisher, web)
  const mailbox = namedMailboxBrief(prompt)
  if (mailbox) return findNamedMailbox(mailbox, AbortSignal.timeout(16000), readPublisher, web)
  const freightRole = freightPhoneBrief(prompt)
  if (freightRole) return freightPhones(freightRole, AbortSignal.timeout(20000), readPublisher)
  const sector = sectorStaffBrief(prompt)
  if (sector) return sectorStaff(sector, AbortSignal.timeout(30000), web)
  const productContact = productContactBrief(prompt)
  if (productContact) {
    const [found, releases] = await Promise.all([
      productContacts(productContact, AbortSignal.timeout(30000)),
      pressContacts(productContact, AbortSignal.timeout(14000), readPublisher).catch(() => ({
        sources: [],
        rows: [],
        checked: 0,
      })),
    ])
    found.sources.push(...releases.sources)
    for (const row of releases.rows) {
      if (!found.rows.some((r) => r.email?.toLowerCase() === row.email?.toLowerCase()))
        found.rows.push(row)
    }
    if (releases.rows.length)
      found.warnings = found.warnings.filter((w) => !w.startsWith('No published individual'))
    return {
      ...found,
      pressChecks: { mailboxLookups: releases.checked, withWorkEmail: releases.rows.length },
    }
  }
  const buyers = socialBuyerBrief(prompt)
  if (buyers) return socialBuyers(buyers, AbortSignal.timeout(15000))
  const buyingTopic =
    /^(?:find|show)(?: me)? (?:recent )?reddit (?:buying|purchase) requests for (.{2,100}?)[?.!]?$/i.exec(
      prompt.trim(),
    )?.[1]
  const redditTopic =
    buyingTopic ||
    /^(?:search reddit for|find(?: me)? reddit) posts about (.{2,160}?)\s*[?.!]?$/i.exec(
      prompt.trim(),
    )?.[1]
  if (redditTopic) {
    const terms = redditTopic.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
    const sources: Source[] = []
    const seen = new Set<string>()
    const warnings: string[] = []
    try {
      const archived = await discussions(
        redditTopic,
        AbortSignal.timeout(12000),
        undefined,
        Date.now(),
        !!buyingTopic,
      ).catch(() => {
        warnings.push('Reddit community index unavailable.')
        return []
      })
      sources.push(...archived)
      const recentOnly = buyingTopic && /^(?:find|show)(?: me)? recent reddit/i.test(prompt.trim())
      const hits =
        archived.length || recentOnly
          ? []
          : await web('site:reddit.com/r/ ' + redditTopic, AbortSignal.timeout(10000))
      for (const hit of hits) {
        let url: URL
        try {
          url = publicUrl(hit.url)
        } catch {
          continue
        }
        const post = /^\/r\/\w+\/comments\/([a-z0-9]+)(?:\/[^/]+)?\/?$/i.exec(url.pathname)
        if (!post || !/^(?:www\.|old\.)?reddit\.com$/i.test(url.hostname) || seen.has(post[1]))
          continue
        const words: string[] =
          (hit.title + ' ' + hit.description).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
        if (!terms.length || !terms.every((term) => words.includes(term))) continue
        if (buyingTopic && !buyingRequest(hit.title, buyingTopic)) continue
        seen.add(post[1])
        sources.push(hit)
      }
      if (!sources.length)
        warnings.push('No matching Reddit posts found in the public search index.')
    } catch {
      warnings.push('Reddit post search unavailable.')
    }
    return {
      mode: 'web' as const,
      criteria: { market: '', category: 'Reddit posts', contact: 'Any' },
      screened: sources.length,
      rows: [] as Lead[],
      sources,
      warnings,
    }
  }
  const social = blueskyBrief(prompt)
  if (social) return searchBluesky(social, AbortSignal.timeout(10000))
  const freelance = freelanceBrief(prompt)
  if (freelance) return freelanceSearch(freelance, AbortSignal.timeout(20000))
  const project = wordpressProjectBrief(prompt)
  if (project) return wordpressProjects(project, AbortSignal.timeout(15000))
  const buyer = forumBuyerBrief(prompt)
  if (buyer) return forumBuyers(buyer, AbortSignal.timeout(20000))
  const tender = tenderBrief(prompt)
  if (tender) return searchTenders(tender, AbortSignal.timeout(24000))
  const discussion = hnDiscussionBrief(prompt)
  if (discussion) return hnDiscussions(discussion, AbortSignal.timeout(12000))
  const hiring = hiringPostBrief(prompt)
  if (hiring) return hiringPosts(hiring, AbortSignal.timeout(16000))
  const startups = startupBrief(prompt)
  let startupWarnings: string[] = []
  if (startups) {
    const found = await searchStartups(startups)
    if (
      found.rows.length ||
      startups.contact ||
      !startups.seed ||
      /\b(?:YC|Y Combinator)\b/i.test(prompt)
    )
      return found
    startupWarnings = [...found.warnings, 'No YC peers returned. Expanded to web research.']
  }
  const signal = AbortSignal.timeout(16000)
  const company = companyBrief(prompt)
  if (company) return searchCompanies(company, signal)
  const practice = practiceBrief(prompt)
  if (practice) return searchPractices(practice, AbortSignal.timeout(25000))
  const staff = staffBrief(prompt)
  if (staff) {
    const domain = new URL(staff.address)
    const enrichMissingEmail = !!staff.requireEmail && staff.allowChart && domain.pathname === '/'
    const found = await searchStaff({ ...staff, enrichMissingEmail }, signal, readPublisher)
    const missingEmail = enrichMissingEmail ? found.rows.filter((person) => !person.email) : []
    if (enrichMissingEmail) found.rows = found.rows.filter((person) => person.email)
    const result =
      deepStaff && !found.rows.length && staff.allowChart && new URL(staff.address).pathname === '/'
        ? await searchIndexedStaff(staff, found, web, readPublisher, AbortSignal.timeout(12000))
        : found
    const pressSources: Source[] = []
    if (missingEmail.length && !found.rows.length) {
      const signal = AbortSignal.timeout(16000)
      const people = missingEmail.slice(0, 3)
      const host = domain.hostname.replace(/^www\./, '')
      const [results, listings, releases] = await Promise.all([
        findBatchMailboxes(
          people.map((p) => ({ name: p.name, domain: host })),
          signal,
          readPublisher,
          web,
        ),
        Promise.all(
          people.map((p) =>
            tradeDirectoryMailbox(
              p.name,
              host,
              AbortSignal.any([signal, AbortSignal.timeout(6000)]),
              readPublisher,
            ).catch(() => undefined),
          ),
        ),
        Promise.all(
          people.map((p) =>
            companyReleases(
              host,
              AbortSignal.any([signal, AbortSignal.timeout(8000)]),
              readPublisher,
              p.name,
            ).catch(() => []),
          ),
        ),
      ])
      for (const [i, person] of people.entries()) {
        const published = results.rows.find((row) => row.name === person.name)
        pressSources.push(...releases[i])
        const wire = releases[i].find((release) => release.email)
        const contact =
          published ||
          listings[i] ||
          (wire?.email ? { email: wire.email, source: wire.url } : undefined)
        if (
          !contact ||
          (!published && listings.some((other, j) => i !== j && other?.email === contact.email))
        )
          continue
        result.rows.push({
          ...person,
          email: contact.email,
          directory: person.source,
          source: contact.source,
          signal:
            person.kind +
            ' listed at ' +
            person.source +
            (published
              ? '. Individual work email published by the employer.'
              : listings[i]
                ? '. Individual work email listed by ABF Journal.'
                : '. Named media contact on the employer’s release.'),
        })
      }
      if (!result.rows.length)
        result.warnings.push(
          'Located the requested role. No published work email recovered for the people checked.',
        )
    }
    const sources = new Map(
      result.rows.map((row) => [
        row.source,
        {
          url: row.source,
          title: new URL(row.source).hostname,
          description: row.signal,
        },
      ]),
    )
    for (const source of pressSources) sources.set(source.url, source)
    return { ...result, sources: [...sources.values()] }
  }
  const developer = developerBrief(prompt)
  if (developer) return githubDevelopers(developer, signal)
  const github = githubBrief(prompt)
  if (github) return githubOrganizations(github, signal)
  const query = discoveryQuery(prompt)
  const plan = leadershipBrief(prompt)
  const local = placeBrief(prompt)
  let listings = 0
  const sources: Source[] = [],
    rows: Lead[] = [],
    warnings: string[] = startupWarnings
  const position = professionalRole(prompt)
  const companyQuery = organizationQuery(prompt)
  let queries = position
    ? [
        position.company + ' "' + position.role + '"',
        'site:linkedin.com/in ' + position.company + ' ' + position.role,
      ]
    : [companyQuery || query]
  const assist = !!process.env.NICEHUNCH_RESEARCH_MODEL && !plan && !local && !position
  if (local) {
    let profileChecks
    let websiteChecks
    try {
      const found = await places(
        local,
        AbortSignal.timeout(local.siteEmail || local.platform ? 26000 : 15000),
      )
      rows.push(...found.rows)
      listings = found.inspected
      if ('profileChecks' in found) profileChecks = found.profileChecks
      if ('websiteChecks' in found) websiteChecks = found.websiteChecks
      if (found.partial) warnings.push('Local directory covered the city centre only.')
      if (local.siteEmail && local.contact !== 'either' && rows.length < local.limit)
        warnings.push('Only emails published on matched business websites are included.')
    } catch {
      warnings.push('City boundary or local business directory unavailable.')
    }
    if (rows.length || local.siteEmail || local.platform) {
      return {
        mode: 'web' as const,
        criteria: { market: local.city, category: local.label, contact: local.contact ?? 'Any' },
        screened: listings,
        requested: local.limit,
        ...(profileChecks ? { profileChecks } : {}),
        ...(websiteChecks ? { websiteChecks } : {}),
        rows,
        sources: rows.map((row) => ({ url: row.source, title: row.name, description: row.signal })),
        warnings,
      }
    }
  }
  if (assist && !companyQuery) {
    try {
      const planned = await planQueries(prompt, AbortSignal.timeout(25000))
      if (planned.length) queries = planned
    } catch {
      warnings.push('Local query planner unavailable.')
    }
  }
  const searchSignal = assist || local ? AbortSignal.timeout(16000) : signal
  const results = await Promise.allSettled([
    ...queries.map((q) => web(q, searchSignal)),
    headlines(queries[0], searchSignal),
  ])
  const seen = new Set<string>()
  for (const [index, result] of results.entries()) {
    if (result.status === 'rejected') {
      warnings.push((index === queries.length ? 'News' : 'Web search') + ' unavailable.')
      continue
    }
    for (const hit of result.value) {
      try {
        const url = publicUrl(hit.url).href
        if (!hit.title || seen.has(url)) continue
        seen.add(url)
        sources.push({ ...hit, url })
      } catch {
        /* Discard unsupported source URLs. */
      }
    }
  }
  if (position) {
    const profiles = roleMatches(position, sources)
    const examined = await Promise.allSettled(
      sources
        .filter((s) => new URL(s.url).hostname !== 'news.google.com')
        .slice(0, 5)
        .map(async (s) => {
          const url = publicUrl(s.url)
          const page = await readPublisher(url, AbortSignal.timeout(5000))(url)
          return publishedRoleMatches(position, page.metadata, page.url)
        }),
    )
    const unique = new Map<string, Lead>()
    for (const row of [
      ...profiles,
      ...examined.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])),
    ]) {
      const key = row.name.normalize('NFKC').toLowerCase()
      if (!unique.get(key)?.email) unique.set(key, row)
    }
    rows.push(...unique.values())
  }
  if (plan) {
    try {
      rows.push(...(await leadership(plan, AbortSignal.timeout(10000))))
    } catch {
      warnings.push('Leadership lookup unavailable.')
    }
  }
  if (assist && sources.length) {
    try {
      async function readExcerpts(hits: Source[], deadline: AbortSignal) {
        const docs = hits.slice(0, 10).map((s) => ({ ...s }))
        await Promise.all(
          docs.slice(0, 3).map(async (doc) => {
            try {
              const url = publicUrl(doc.url)
              if (url.hostname === 'news.google.com') return
              const page = await readPublisher(
                url,
                AbortSignal.any([deadline, AbortSignal.timeout(4500)]),
              )(url)
              doc.description = (doc.description + ' ' + page.text.slice(0, 4000)).trim()
            } catch {
              /* The excerpt is still available. */
            }
          }),
        )
        return docs
      }
      const deadline = AbortSignal.timeout(45000)
      const docs = await readExcerpts(sources, deadline)
      if (companyQuery) {
        rows.push(
          ...(await findOrganizationContacts(
            prompt,
            docs,
            async (query, signal) => readExcerpts(await web(query, signal), signal),
            deadline,
          )),
        )
      } else {
        rows.push(...(await reviewSources(prompt, docs, deadline)))
      }
    } catch {
      warnings.push('Local lead review unavailable.')
    }
  }
  const contact = requestedContact(prompt)
  return {
    mode: 'web' as const,
    criteria: {
      market: local?.city ?? '',
      category: local?.label ?? 'Internet research',
      contact: contact ?? 'Any',
    },
    screened: sources.length + listings,
    rows: rows.filter((row) => !contact || meetsContact(row, contact)),
    sources,
    warnings: [...new Set(warnings)],
  }
}
