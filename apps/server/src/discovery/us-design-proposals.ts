import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { publisherReader } from './contact.js'
import { publicUrl } from './public-page.js'
import type { Lead } from '../leads/lead.model.js'

type Page = Pick<Awaited<ReturnType<ReturnType<typeof publisherReader>>>, 'url' | 'links' | 'text'>
const dateText = '([A-Z][a-z]+ \\d{1,2}, \\d{4})'
function noticeDay(text: string, label: string) {
  const value = text.match(new RegExp(label + '\\s*:\\s*' + dateText, 'i'))?.[1]
  const stamp = value && Date.parse(value + ' 00:00:00 GMT')
  return typeof stamp === 'number' && Number.isFinite(stamp)
    ? new Date(stamp).toISOString().slice(0, 10)
    : undefined
}

function publishedAddress(link: string) {
  if (/^mailto:/i.test(link)) return link.slice(7).split('?')[0]
  // Some buyer websites render their public mailto link in the browser.
  const encoded = /^\/cdn-cgi\/l\/email-protection#((?:[0-9a-f]{2}){4,600})$/i.exec(link)?.[1]
  if (!encoded) return
  const bytes = Buffer.from(encoded, 'hex')
  return Buffer.from(bytes.subarray(1).map((b) => b ^ bytes[0]))
    .toString('utf8')
    .split('?')[0]
}

export function designNotice(page: Page, week: boolean, now: Date): Lead | undefined {
  const text = page.text.replace(/\s+/g, ' ')
  if (
    !/website redesign|redesign (?:and rebuild )?(?:the |our |its )?website/i.test(text) ||
    /(?:solicitation|RFP|request for proposals) (?:is |has been )?(?:cancelled|canceled|withdrawn)/i.test(
      text,
    )
  )
    return
  const issuer = /^\s*Issued by[ :]+([A-Z][^\n:]{2,85})$/m.exec(page.text)?.[1]?.trim()
  const buyer =
    issuer ||
    page.text.match(
      /(?:^|\n)(?:The )?([A-Z][\w’'-]*(?: (?:of|and|the|[A-Z][\w’'-]*)){1,10}) \([A-Z]{2,9}\) seeks a qualified vendor\b/,
    )?.[1] ||
    text.match(
      /\b(?:The )?([A-Z][\w’'-]*(?: (?:of|and|the|[A-Z][\w’'-]*)){1,10}) (?:seeks|invites|requests) proposals\b/,
    )?.[1]
  const due = noticeDay(text, '(?:proposals due|proposal submission deadline)')
  const published = noticeDay(text, '(?:RFP released|RFP release date)')
  const today = now.toISOString().slice(0, 10)
  if (
    !buyer ||
    !due ||
    due <= today ||
    (published && published > today) ||
    (week &&
      (!published || published < new Date(now.getTime() - 6 * 86400000).toISOString().slice(0, 10)))
  )
    return
  const section =
    /proposals (?:must|should) be (?:submitted|sent) (?:by email |via email )?to\s*:?\s*([^;]{1,170})/i.exec(
      text,
    )?.[1]
  const submission =
    section ||
    /submit proposals(?: electronically)?(?: no later than [A-Za-z]+ \d{1,2}, \d{4})? to\s*:\s*(?:[•-]\s*)?([^;]{1,170})/i.exec(
      text,
    )?.[1]
  if (!submission) return
  const namedSubmission =
    /submit proposals(?: electronically)?[^:\n]{0,90} to:[ \t]*\r?\n[A-Z][A-Za-z .'’-]{2,50},[ \t]*[A-Za-z -]{2,50}\r?\n[ \t]*([\w.%+-]+@[\w.-]+\.[a-z]{2,})/i.exec(
      page.text,
    )?.[1]
  const literal = /^[\w.%+-]+@[\w.-]+\.[a-z]{2,}/i.exec(submission)?.[0] || namedSubmission
  const mail = [
    ...new Set(
      page.links
        .map(publishedAddress)
        .filter((s): s is string => !!s)
        .map((s) => s.toLowerCase()),
    ),
  ]
  const email =
    literal ||
    (/^\[email\s*protected\]/i.test(submission) && mail.length === 1 ? mail[0] : undefined)
  if (
    !email ||
    !/^[\w.%+-]+@[\w.-]+\.[a-z]{2,}$/i.test(email) ||
    page.url.hostname.replace(/^www\./, '') !== email.split('@')[1].toLowerCase()
  )
    return
  return {
    id: 'us-design-rfp-' + createHash('sha256').update(page.url.href).digest('hex').slice(0, 24),
    name: buyer.split(/\s+The\s+/).at(-1)!,
    kind: 'Public tender',
    market: 'United States',
    address: '',
    source: page.url.href,
    email,
    signal:
      'Website redesign · Proposals due ' +
      due +
      (published ? ' · Published ' + published : '') +
      '.',
    checked: now.toISOString(),
  }
}

export async function usDesignProposals(
  week: boolean,
  signal: AbortSignal,
  reader = publisherReader,
) {
  const index = new URL('https://deeprfp.com/opportunities/us-website-design-rfps/')
  const indexes = [index, new URL('https://leadiy.co/opportunities/formats/procurement/')]
  const pages = await Promise.allSettled(indexes.map((url) => reader(url, signal)(url)))
  const links = new Map<string, boolean>()
  for (const [i, result] of pages.entries()) {
    if (result.status !== 'fulfilled') continue
    for (const href of result.value.links) {
      if (!/^https?:/i.test(href)) continue
      let url: URL
      try {
        url = publicUrl(href)
      } catch {
        continue
      }
      if (url.hostname === indexes[i].hostname || !/rfp|procurement|redesign/i.test(url.pathname))
        continue
      if (i && !(/\.pdf$/i.test(url.pathname) && /redesign/i.test(url.pathname))) continue
      if (!links.has(url.href)) links.set(url.href, !i)
    }
  }
  const candidates = [...links.keys()].slice(0, 8)
  const checked = await Promise.allSettled(
    candidates.map(async (href) => {
      const url = new URL(href)
      const notice = designNotice(
        await reader(url, signal, undefined, false, extractPdf)(url),
        week,
        new Date(),
      )
      if (notice && !links.get(href)) notice.market = ''
      return notice
    }),
  )
  const failed = checked.filter((r) => r.status === 'rejected').length
  return {
    screened: candidates.length,
    rows: checked.flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value] : [])),
    warnings:
      failed || pages.some((r) => r.status === 'rejected')
        ? [
            ...(failed
              ? [
                  failed +
                    (failed === 1 ? ' buyer notice page' : ' buyer notice pages') +
                    ' could not be read.',
                ]
              : []),
            ...(pages.some((r) => r.status === 'rejected')
              ? ['A proposal index could not be read.']
              : []),
          ]
        : [],
  }
}

function extractPdf(bytes: Buffer, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      'pdftotext',
      ['-f', '1', '-l', '30', '-layout', '-', '-'],
      { timeout: 3500, maxBuffer: 512000, signal },
      (error, text) => (error ? reject(error) : resolve(text)),
    )
    child.stdin?.on('error', reject)
    child.stdin?.end(bytes)
  })
}
