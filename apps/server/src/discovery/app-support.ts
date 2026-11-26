import type { ChannelRule } from './business-contact.js'
import { publisherReader } from './contact.js'
import { publicUrl } from './public-page.js'

type Search = (query: string, signal: AbortSignal) => Promise<{ url: string }[]>

export async function appSupportContact(
  name: string,
  website: string,
  rule: ChannelRule,
  signal: AbortSignal,
  search: Search,
  reader = publisherReader,
) {
  const host = publicUrl(website).hostname.replace(/^www\./, '')
  const hits = await search('site:play.google.com/store/apps/details ' + name, signal)
  const guides = new Set<string>()
  for (const hit of hits) {
    try {
      const url = publicUrl(hit.url)
      if (
        (url.hostname === host || url.hostname.endsWith('.' + host)) &&
        /(?:^|[/-])(?:downloads?|install(?:ation)?|android)(?:[./-]|$)/i.test(url.pathname)
      )
        guides.add(url.href)
    } catch {
      /* Skip invalid search results. */
    }
  }
  for (const guide of [...guides].slice(0, 2)) {
    const url = new URL(guide)
    const page = await reader(url, signal)(url).catch(() => undefined)
    if (!page) continue
    const apps = new Set<string>()
    for (const link of page.links) {
      try {
        const target = publicUrl(link, page.url)
        const id = target.searchParams.get('id')
        if (
          target.origin === 'https://play.google.com' &&
          target.pathname === '/store/apps/details' &&
          id &&
          /^[a-z][\w]*(?:\.[\w]+)+$/i.test(id)
        )
          apps.add(id)
      } catch {
        /* Other links are outside the app store. */
      }
    }
    for (const id of [...apps].slice(0, 2)) {
      const listing = new URL('https://play.google.com/store/apps/details')
      listing.search = new URLSearchParams({ id, hl: 'en_US' }).toString()
      const app = await reader(listing, signal)(listing).catch(() => undefined)
      if (!app) continue
      const matchesEmployer = app.links.some((link) => {
        try {
          const u = publicUrl(link)
          return u.hostname.replace(/^www\./, '') === host && u.pathname === '/'
        } catch {
          return false
        }
      })
      if (!matchesEmployer) continue
      const support = app.text.match(
        /\bApp support\s+expand_more\b(.{1,650}?)(?:\bAbout the developer\b|\bSimilar apps\b|$)/i,
      )?.[1]
      if (!support) continue
      const listed = support
        .match(/\bSupport email\s+([\w.+%-]+@[\w.-]+\.[a-z]{2,})\b/i)?.[1]
        .toLowerCase()
      const email =
        listed?.split('@')[1] === host &&
        app.links.some((link) => link.toLowerCase() === 'mailto:' + listed)
          ? listed
          : undefined
      const phone = support
        .match(/\bPhone number\s+(\+[\d ()-]{6,22}\d)(?=\s+(?:email|shield|public)\b|$)/i)?.[1]
        .replace(/[ ().-]/g, '')
      const validPhone = phone && /^\+\d{7,15}$/.test(phone) ? phone : undefined
      if (
        rule === 'both'
          ? email && validPhone
          : rule === 'email'
            ? email
            : rule === 'phone'
              ? validPhone
              : email || validPhone
      )
        return { email, phone: validPhone, source: listing.href, guide: page.url.href }
    }
  }
}
