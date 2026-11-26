import { publisherReader } from './contact.js'

// Match a company's own financing record on the publisher's profile. Related
// companies and investors can appear elsewhere on the same page.
async function financialProfile(
  name: string,
  website: string,
  signal: AbortSignal,
  reader = publisherReader,
) {
  const host = new URL(website).hostname.replace(/^www\./, '')
  const slug = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  if (!slug) return
  const url = new URL('https://www.cbinsights.com/company/' + slug + '/financials')
  const page = await reader(url, signal)(url)
  if (
    page.url.href !== url.href ||
    !page.links.some((link) => {
      try {
        return new URL(link).hostname.replace(/^www\./, '') === host
      } catch {
        return false
      }
    })
  )
    return
  const normalized = page.text.replace(/[’‘]/g, "'").replace(/\s+/g, ' ')
  const marker = name.replace(/[’‘]/g, "'").toLowerCase() + "'s latest funding round was "
  const index = normalized.toLowerCase().indexOf(marker)
  if (index < 0 || (index > 0 && /[\p{L}\p{N}-]/u.test(normalized[index - 1]))) return
  const statement = normalized.slice(index + marker.length)
  const match =
    /^(?:an? )?(Series [A-Z]|Seed VC|Seed|Pre-Seed|IPO|Acquired|Private Equity|Debt)(?= (?:for |on |in )|\s*\.)/i.exec(
      statement,
    )
  if (!match) return
  return { round: match[1], source: url.href }
}

export async function latestFundingRound(
  name: string,
  website: string,
  signal: AbortSignal,
  reader = publisherReader,
) {
  const current = await financialProfile(name, website, signal, reader).catch(() => undefined)
  if (current || signal.aborted) return current
  const about = new URL('/about/', website)
  const page = await reader(about, signal)(about)
  if (page.url.hostname.replace(/^www\./, '') !== about.hostname.replace(/^www\./, '')) return
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const alias = new RegExp(
    '(?:^|[^\\p{L}\\p{N}-])' +
      escaped +
      ',? formerly ([\\p{L}\\p{N} .&-]{1,64}?) \\(([a-z0-9.-]+\\.[a-z]{2,})\\)',
    'iu',
  ).exec(page.text)
  if (!alias) return
  const previous = await financialProfile(alias[1], 'https://' + alias[2], signal, reader)
  if (previous) return { ...previous, identitySource: page.url.href }
}
