export type SocialProfile = {
  platform: 'Facebook' | 'Instagram' | 'LinkedIn' | 'Bluesky'
  url: string
  source: string
  checked: string
}

export function socialAccount(raw: string) {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return
  const host = url.hostname.replace(/^[a-z]{2}\.(?=linkedin\.com$)/i, '').replace(/^www\./, '')
  if (host === 'bsky.app') {
    const handle = /^\/profile\/((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})\/?$/i
      .exec(url.pathname)?.[1]
      ?.toLowerCase()
    if (handle && handle.length <= 253 && handle !== 'handle.invalid')
      return { platform: 'Bluesky' as const, handle, url: 'https://bsky.app/profile/' + handle }
    return
  }
  const platforms = {
    'facebook.com': 'Facebook',
    'instagram.com': 'Instagram',
    'linkedin.com': 'LinkedIn',
  } as const
  const platform = platforms[host as keyof typeof platforms]
  if (!platform) return
  const path = url.pathname.replace(/\/$/, '')
  const match = (
    platform === 'LinkedIn' ? /^\/company\/([a-z\d_-]+)$/i : /^\/([a-z\d._-]+)$/i
  ).exec(path)
  if (
    !match ||
    /\.php$|^(?:sharer?|share|login|explore|groups|events|stories|p|reels?|watch|pages|help|privacy|accounts|direct|dialog|plugins|about|marketplace|settings|people|business|policies)$/i.test(
      match[1],
    )
  )
    return
  return { platform, handle: match[1], url: 'https://www.' + host + path + '/' }
}

export function linkedinPersonUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const match =
    /^https:\/\/(?:(?:www|[a-z]{2})\.)?linkedin\.com\/in\/([\w%-]{1,160})\/?(?:[?#].*)?$/i.exec(
      value,
    )
  if (match && !/%(?:2f|5c|00)/i.test(match[1]))
    return 'https://www.linkedin.com/in/' + match[1] + '/'
}
