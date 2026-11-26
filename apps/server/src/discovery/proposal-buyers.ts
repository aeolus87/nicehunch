import { usDesignProposals } from './us-design-proposals.js'
import { createHash } from 'node:crypto'
import type { Lead } from '../leads/lead.model.js'
import { fetchApproved } from './fetch-approved.js'
import { limited, publicUrl } from './public-page.js'
import { searchTenders } from './nyc-tenders.js'

export function proposalBrief(prompt: string) {
  const match =
    /^(?:find|show)(?: me)?(?: (\d{1,2}))? (?:organizations|buyers|agencies) (?:asking for (?:a |an )?([a-z -]+?) this week with|with open requests for ([a-z -]+?) proposals and) a public email or phone[.!?]?$/i.exec(
      prompt.trim(),
    )
  if (!match) return
  const topic = (match[2] || match[3]).toLowerCase().trim()
  if (
    !topic ||
    topic.length > 60 ||
    /\b(?:near|in|without|excluding|only|with|except|and|or)\b/.test(topic)
  )
    return
  return { topic, week: !!match[2], limit: Math.min(20, Math.max(1, Number(match[1] || 5))) }
}

// CanadaBuys includes quoted newlines and escaped double quotes in descriptions.
function* csvRows(csv: string) {
  const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/gy
  let row: string[] = []
  while (field.lastIndex < csv.length) {
    const match = field.exec(csv)
    if (!match) throw Error('Invalid notices CSV')
    row.push(match[1] === undefined ? match[2] : match[1].replaceAll('""', '"'))
    if (match[3] !== ',') {
      yield row
      row = []
    }
  }
}

type Plan = NonNullable<ReturnType<typeof proposalBrief>>
export function canadianProposalRows(csv: string, plan: Plan, now: Date) {
  const iterator = csvRows(csv.replace(/^\uFEFF/, ''))
  const header = iterator.next().value
  if (!header) throw Error('Missing notice headers')
  const columns = new Map(header.map((key, i) => [key, i]))
  const today = now.toISOString().slice(0, 10)
  const earliest = new Date(now.getTime() - 6 * 86400000).toISOString().slice(0, 10)
  const buyers = new Map<string, Lead>()
  let screened = 0
  for (const fields of iterator) {
    const get = (key: string) => {
      const i = columns.get(key)
      if (i === undefined) throw Error('Missing notice column')
      return fields[i]?.trim() || ''
    }
    screened++
    if (
      get('tenderStatus-appelOffresStatut-eng') !== 'Open' ||
      get('noticeType-avisType-eng') !== 'Request for Proposal'
    )
      continue
    const title = get('title-titre-eng')
    if (
      !plan.topic
        .split(/\s+/)
        .every((word) => new RegExp('\\b' + word + '(?:s|ing)?\\b', 'i').test(title))
    )
      continue
    const due = get('tenderClosingDate-appelOffresDateCloture').slice(0, 10)
    const published = get('publicationDate-datePublication')
    // Times are supplied without an offset. Withhold notices due today.
    if (
      ![due, published].every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) ||
      due <= today ||
      published > today ||
      (plan.week && published < earliest)
    )
      continue
    const name = get('contractingEntityName-nomEntitContractante-eng')
    const emailText = get('contactInfoEmail-informationsContactCourriel')
    const email = /^[^\s<>@,;]+@[^\s<>@,;]+\.[a-z]{2,}$/i.test(emailText) ? emailText : undefined
    const phoneText = get('contactInfoPhone-contactInfoTelephone')
    const phone =
      /^[+\d\s().-]+$/.test(phoneText) && /^1?\d{10}$/.test(phoneText.replace(/\D/g, ''))
        ? phoneText
        : undefined
    if (!name || (!email && !phone)) continue
    let source: string
    try {
      const notice = get('noticeURL-URLavis-eng')
      if (notice) source = publicUrl(notice).href
      else {
        const file = get('attachment-piecesJointes-eng')
          .split(',')
          .map((s) => s.trim())
          .find((s) =>
            /^https:\/\/canadabuys\.canada\.ca\/sites\/default\/files\/webform\/tender_notice\/[^?#]+\.pdf$/i.test(
              s,
            ),
          )
        if (!file) continue
        source = publicUrl(file).href
      }
    } catch {
      continue
    }
    const key = name.toLowerCase()
    if (buyers.has(key)) continue
    buyers.set(key, {
      id:
        'canadabuys-' +
        createHash('sha256')
          .update(get('referenceNumber-numeroReference') || source)
          .digest('hex')
          .slice(0, 24),
      name,
      kind: 'Public tender',
      market: 'Canada',
      address: '',
      source,
      email,
      phone,
      signal: title + ' · Published ' + published + ' · Proposals due ' + due + '.',
      checked: now.toISOString(),
    })
  }
  return { rows: [...buyers.values()], screened }
}

export async function proposalBuyers(plan: Plan, signal: AbortSignal) {
  const warnings: string[] = []
  const rows: Lead[] = []
  let screened = 0
  const canada = async () => {
    const url = new URL(
      'https://canadabuys.canada.ca/opendata/pub/openTenderNotice-ouvertAvisAppelOffres.csv',
    )
    const response = await fetchApproved(url, 16000000, signal)
    if (!response.ok) throw Error()
    return canadianProposalRows(await limited(response, 16000000), plan, new Date())
  }
  const design = /^(?:web|website) redesign$/i.test(plan.topic)
  const providers = [
    'CanadaBuys',
    ...(design ? ['US design RFP index'] : []),
    ...(!plan.week ? ['NYC City Record'] : []),
  ]
  const results = await Promise.allSettled([
    canada(),
    ...(design ? [usDesignProposals(plan.week, signal)] : []),
    ...(!plan.week
      ? [searchTenders({ term: plan.topic, limit: plan.limit, contact: 'either' }, signal)]
      : []),
  ])
  for (const [i, result] of results.entries()) {
    if (result.status === 'rejected') {
      warnings.push(providers[i] + ' lookup unavailable.')
      continue
    }
    screened += result.value.screened
    if ('warnings' in result.value && Array.isArray(result.value.warnings))
      warnings.push(...result.value.warnings)
    for (const row of result.value.rows)
      if (
        rows.length < plan.limit &&
        !rows.some((r) => r.name.toLowerCase() === row.name.toLowerCase())
      )
        rows.push(row)
  }
  return {
    mode: 'web' as const,
    criteria: {
      market: providers.join(', '),
      category: 'Open proposal requests',
      contact: 'Email or phone',
    },
    rows,
    screened,
    warnings,
    sources: rows.map((r) => ({ title: r.name, url: r.source, description: r.signal })),
  }
}
