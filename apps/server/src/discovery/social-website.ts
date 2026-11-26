import { socialAccount } from '@briefavane/core'

// Only explicit business website fields call this parser.
export function socialWebsite(raw: string) {
  try {
    const value = raw.trim()
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : 'https://' + value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port)
      return
    url.protocol = 'https:'
    const host = url.hostname.toLowerCase().replace(/^(?:www\.|m\.)/, '')
    if (host !== 'facebook.com' && host !== 'instagram.com') return
    url.hostname = host
    if (host === 'facebook.com') {
      const legacy = /^\/(?:pages|people)\/[a-z0-9._%-]+\/(\d{5,20})\/?$/i.exec(url.pathname)
      const id =
        legacy?.[1] ?? (url.pathname === '/profile.php' ? url.searchParams.get('id') : undefined)
      if (id && /^\d{5,20}$/.test(id))
        return {
          platform: 'Facebook' as const,
          handle: id,
          url: 'https://www.facebook.com/profile.php?id=' + id,
        }
    }
    return socialAccount(url.href)
  } catch {
    return
  }
}
