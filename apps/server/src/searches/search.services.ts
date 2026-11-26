import { requestedContact, meetsContact } from '@briefavane/core'
import { published } from '../leads/catalog.js'
import { openMap } from '../leads/osm-catalog.js'

const normalized = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '')
const catalog = [
  ...published,
  ...openMap.filter(
    (row) =>
      !published.some(
        (item) => item.market === row.market && normalized(item.name) === normalized(row.name),
      ),
  ),
]
export const inventory = new Map(catalog.map((lead) => [lead.id, lead]))
const offerings = [
  { label: 'Dental clinic', pattern: /dent(al|ist|istry)/i },
  { label: 'Cafe', pattern: /caf[eé]|coffee shop/i },
  { label: 'Restaurant', pattern: /restaurants?/i },
  { label: 'Hairdresser', pattern: /hairdress|salons?/i },
  { label: 'Hotel', pattern: /hotels?/i },
  { label: 'Pub', pattern: /\bpubs?\b/i },
]
export function search(prompt: string) {
  const contact = requestedContact(prompt)
  const market = ['Manchester', 'Sydney', 'Manila'].find((city) =>
    new RegExp('\\b' + city + '\\b', 'i').test(prompt),
  )
  const category = offerings.find((item) => item.pattern.test(prompt))?.label
  const warnings: string[] = []
  if (!market)
    warnings.push(
      'Choose Manchester, Sydney, or Manila. This preview covers a limited inventory in those markets.',
    )
  if (!category)
    warnings.push('Choose dental clinics, cafés, restaurants, hairdressers, hotels, or pubs.')
  const criteria = {
    market: market ?? '',
    category: category ?? '',
    contact: contact
      ? { both: 'Email and phone', either: 'Phone or email', phone: 'Phone', email: 'Email' }[
          contact
        ]
      : 'Any',
  }
  const branches =
    market && category
      ? catalog.filter((row) => row.market.startsWith(market) && row.kind === category)
      : []
  const rows = branches.filter((row) => {
    if (contact && !meetsContact(row, contact)) return false
    if (
      /phone booking|bookings? by phone|book by phone/i.test(prompt) &&
      row.id !== 'manchester-dental'
    )
      return false
    return true
  })
  if (
    /implants?|independent|hiring|funding|open now|revenue|employees|accepting new|without|only\b(?!.*\bemail\b)/i.test(
      prompt,
    )
  ) {
    warnings.push(
      'Additional requirements need manual review. The preview can verify category, location and the supported contact criteria.',
    )
  }
  if (
    !warnings.length &&
    !prompt
      .toLowerCase()
      .replace(/[^\p{L}\p{N} ]/gu, ' ')
      .split(/\s+/)
      .every((word) =>
        /^(?:\d+|please|find|show|give|me|up|to|local|businesses|in|manchester|sydney|manila|dental|clinics?|dentists?|caf[eé]s?|coffee|shops?|restaurants?|hairdressers?|salons?|hotels?|pubs?|with|a|an|public|published|publicly|listed|business|email|address|phone|telephone|number|and|or|both|either|bookings?|by|book|that|accept|)$/.test(
          word,
        ),
      )
  ) {
    warnings.push('This brief includes requirements outside the saved catalog.')
  }
  const limit = Number(prompt.match(/^\s*(?:find\s+)?(\d{1,3})\s/i)?.[1] ?? '50')
  return {
    criteria,
    screened: branches.length,
    rows: warnings.length ? [] : rows.slice(0, Math.max(1, Math.min(limit, 100))),
    warnings,
  }
}
