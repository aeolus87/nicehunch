import { meetsContact, normalizeContactWords, requestedContact } from '@briefavane/core'
import { fetchApproved } from './fetch-approved.js'
import { limited } from './public-page.js'
import type { Lead } from '../leads/lead.model.js'

export function tenderBrief(prompt: string) {
  const text = normalizeContactWords(prompt.trim().replace(/[.!?]$/, ''))
  const m = text.match(
    /^(?:find|show)(?: me)?(?: (\d{1,2}))? (?:open |current )?(?:nyc|new york city) (?:tenders|public contracts|solicitations)(?: for ([a-z\d][a-z\d -]{0,59}?))?(?: with (email|phone)(?: (and|or) (email|phone))?)?$/,
  )
  if (!m || /\b(?:with|without|near|only|excluding|over|under)\b/.test(m[2] || '')) return
  return {
    limit: Math.min(30, Math.max(1, Number(m[1] || 10))),
    term: m[2] || '',
    contact: requestedContact(m[3] ? text.slice(text.lastIndexOf(' with ')) : ''),
  }
}
type Plan = NonNullable<ReturnType<typeof tenderBrief>>
type Notice = Partial<
  Record<
    | 'request_id'
    | 'start_date'
    | 'due_date'
    | 'agency_name'
    | 'short_title'
    | 'section_name'
    | 'type_of_notice_description'
    | 'selection_method_description'
    | 'category_description'
    | 'contact_phone'
    | 'email'
    | 'pin',
    string
  >
>
const methods = new Set([
  'competitive sealed bids',
  'competitive sealed proposals',
  'request for proposals',
  'public bid',
  'request for quote',
  'request for quotation',
  'invitation for bids',
])
function localTimestamp(now: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  )
  return (
    parts.year +
    '-' +
    parts.month +
    '-' +
    parts.day +
    'T' +
    parts.hour +
    ':' +
    parts.minute +
    ':' +
    parts.second
  )
}
function topicGroups(term: string) {
  return term
    .split(' ')
    .filter(Boolean)
    .map((word) => (word === 'software' ? ['software', 'information system', 'saas'] : [word]))
}
async function notices(plan: Plan, local: string, signal: AbortSignal): Promise<Notice[]> {
  const url = new URL('https://data.cityofnewyork.us/resource/dg92-zbpx.json')
  const where = [
    "section_name='Procurement'",
    "type_of_notice_description='Solicitation'",
    "due_date > '" + local + "'",
    "start_date <= '" + local + "'",
  ]
  for (const group of topicGroups(plan.term)) {
    const matches = group.flatMap((word) =>
      ['short_title', 'category_description'].map((field) => `lower(${field}) like '%${word}%'`),
    )
    where.push('(' + matches.join(' OR ') + ')')
  }
  url.search = new URLSearchParams({
    $select:
      'request_id,start_date,due_date,agency_name,short_title,section_name,type_of_notice_description,selection_method_description,category_description,contact_phone,email,pin',
    $where: where.join(' AND '),
    $order: 'start_date DESC,request_id DESC',
    $limit: '500',
  }).toString()
  const response = await fetchApproved(url, 1500000, signal)
  if (!response.ok) throw Error('City Record unavailable')
  const data = JSON.parse(await limited(response, 1500000))
  if (!Array.isArray(data)) throw Error('Invalid City Record response')
  return data
}
export function currentNotice(html: string) {
  return />\s*Current\s*<\/div>\s*<label\b[^>]*>\s*Status\s*<\/label>/i.test(html)
}
async function confirm(source: string, signal: AbortSignal) {
  const r = await fetchApproved(new URL(source), 500000, signal)
  if (!r.ok) throw Error('Notice unavailable')
  return currentNotice(await limited(r, 500000))
}
export async function searchTenders(
  plan: Plan,
  signal: AbortSignal,
  read = notices,
  check = confirm,
  now = new Date(),
) {
  const rows: Lead[] = [],
    warnings: string[] = []
  const local = localTimestamp(now),
    seen = new Set<string>()
  let screened = 0,
    unreadable = 0
  try {
    let items: Notice[]
    try {
      items = await read(plan, local, signal)
    } catch (error) {
      if (!plan.term || signal.aborted) throw error
      items = await read({ ...plan, term: '' }, local, signal)
    }
    const eligible: Lead[] = []
    for (const n of items) {
      screened++
      const title = n.short_title?.trim(),
        agency = n.agency_name?.trim(),
        due = n.due_date
      if (
        !title ||
        !agency ||
        !due ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(due) ||
        due.slice(0, 19) <= local ||
        !n.start_date ||
        n.start_date.slice(0, 19) > local ||
        !/^\d{10,12}$/.test(n.request_id || '')
      )
        continue
      if (
        n.section_name !== 'Procurement' ||
        n.type_of_notice_description !== 'Solicitation' ||
        !methods.has(n.selection_method_description?.toLowerCase() || '') ||
        /\b(cancel(?:led|ed|lation)|withdrawn|pre[- ]solicitation|sole source|intent to award)\b/i.test(
          title,
        )
      )
        continue
      const subject =
        title.toLowerCase().replaceAll(agency.toLowerCase(), '') +
        ' ' +
        (n.category_description || '').toLowerCase()
      if (!topicGroups(plan.term).every((group) => group.some((word) => subject.includes(word))))
        continue
      const key =
        agency.toLowerCase() +
        '|' +
        (n.pin?.trim() || title.replace(/^bid extension:\s*/i, '').toLowerCase())
      if (seen.has(key)) continue
      seen.add(key)
      const email = /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(n.email?.trim() || '')
        ? n.email!.trim()
        : undefined
      const phone = n.contact_phone?.trim()
      const channels = {
        email,
        phone:
          phone && /^[+\d\s().-]+$/.test(phone) && /^(1)?\d{10}$/.test(phone.replace(/\D/g, ''))
            ? phone
            : undefined,
      }
      if (plan.contact && !meetsContact(channels, plan.contact)) continue
      eligible.push({
        id: 'nyc-tender-' + n.request_id,
        name: agency,
        kind: 'Public tender',
        tender: {
          title,
          deadlineLocal: due.slice(0, 16),
          timeZone: 'America/New_York',
          reference: n.pin,
        },
        market: 'New York City, US',
        address: '',
        ...channels,
        source: 'https://a856-cityrecord.nyc.gov/RequestDetail/' + n.request_id,
        signal:
          title +
          ' · ' +
          n.selection_method_description +
          ' · Bids due ' +
          due.slice(0, 16).replace('T', ' ') +
          ' New York time.',
        checked: now.toISOString(),
      })
    }
    const cap = Math.min(eligible.length, plan.limit * 4)
    for (let i = 0; i < cap && rows.length < plan.limit && !signal.aborted; i += 4) {
      const results = await Promise.all(
        eligible.slice(i, Math.min(cap, i + 4)).map(async (row) => {
          try {
            return (await check(row.source, signal)) ? row : undefined
          } catch {
            unreadable++
            return
          }
        }),
      )
      for (const row of results) if (row && rows.length < plan.limit) rows.push(row)
    }
    if (unreadable) warnings.push(unreadable + ' notice status checks were unavailable.')
    if (
      items.length === 500 ||
      signal.aborted ||
      (cap < eligible.length && rows.length < plan.limit)
    )
      warnings.push('Search covered a limited set of published notices.')
  } catch {
    warnings.push('City Record could not complete this search.')
  }
  return {
    mode: 'web' as const,
    criteria: {
      market: 'New York City',
      category: 'Open public tenders',
      contact: plan.contact
        ? { email: 'Email', phone: 'Phone', either: 'Email or phone', both: 'Email and phone' }[
            plan.contact
          ]
        : 'Any',
    },
    rows,
    screened,
    sources: rows.map((row) => ({
      title: row.tender!.title,
      url: row.source,
      description: row.signal,
    })),
    warnings,
  }
}
