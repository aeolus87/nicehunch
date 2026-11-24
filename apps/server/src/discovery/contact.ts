import { parse, type DefaultTreeAdapterMap } from 'parse5'
import { publicUrl, readPage, type ReadPage } from './public-page.js'

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
const emailRx = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi
function content(html: string) {
  const words: string[] = [],
    links: string[] = []
  function visit(n: DefaultTreeAdapterMap['node']) {
    if ('tagName' in n && ['script', 'style', 'noscript', 'template'].includes(n.tagName)) return
    if ('value' in n) words.push(n.value)
    if ('tagName' in n && n.tagName === 'a') {
      const href = n.attrs.find((a) => a.name === 'href')?.value
      if (href) links.push(href)
    }
    if ('childNodes' in n) n.childNodes.forEach(visit)
  }
  visit(parse(html))
  return { text: words.join(' ').replace(/\s+/g, ' '), links }
}
function permits(body: string, path: string) {
  const rules: { agents: string[]; field: string; pattern: string }[] = []
  let agents: string[] = [],
    seenRule = false
  for (const raw of body.split(/\r?\n/)) {
    const [key, ...rest] = raw.split('#')[0].split(':')
    if (!rest.length) continue
    const field = key.trim().toLowerCase(),
      value = rest.join(':').trim()
    if (field === 'user-agent') {
      if (seenRule) agents = []
      agents.push(value.toLowerCase())
      seenRule = false
    } else {
      seenRule = true
      rules.push({ agents: [...agents], field, pattern: value })
    }
  }
  const matches = (a: string) => a !== '*' && !!a && 'briefavaneresearch'.includes(a)
  const specific = rules.some((r) => r.agents.some(matches))
  let length = -1,
    allow = true
  for (const { agents, field, pattern } of rules) {
    if (!(specific ? agents.some(matches) : agents.includes('*')) || !pattern) continue
    if (field === 'crawl-delay' && Number(pattern) > 0) return false
    if (!['allow', 'disallow'].includes(field)) continue
    const end = pattern.endsWith('$')
    const parts = (end ? pattern.slice(0, -1) : pattern).split('*')
    let position = 0
    const matched = parts.every((piece, i) => {
      if (!piece) return true
      const at =
        i === 0
          ? path.startsWith(piece)
            ? 0
            : -1
          : end && i === parts.length - 1
            ? path.endsWith(piece)
              ? path.length - piece.length
              : -1
            : path.indexOf(piece, position)
      if (at < position) return false
      position = at + piece.length
      return true
    })
    if (
      matched &&
      (!end || !parts.at(-1) || position === path.length) &&
      (pattern.length > length || (pattern.length === length && field === 'allow'))
    ) {
      length = pattern.length
      allow = field === 'allow'
    }
  }
  return allow
}
export async function checkClinic(
  name: string,
  site: string,
  signal: AbortSignal,
  read: ReadPage = readPage,
) {
  let url = publicUrl(site)
  const host = url.hostname.replace(/^www\./, '')
  const approved = new Map<string, string>()
  async function page(start: URL) {
    let dest = start
    for (let hop = 0; hop < 4; hop++) {
      if (dest.hostname.replace(/^www\./, '') !== host) throw Error('Unrelated host')
      if (!approved.has(dest.origin)) {
        const robots = await read(new URL('/robots.txt', dest), signal)
        if (robots.status !== 404 && robots.status !== 410 && robots.status !== 200)
          throw Error('Robot access unavailable')
        approved.set(dest.origin, robots.status === 200 ? robots.body : '')
      }
      if (!permits(approved.get(dest.origin) ?? '', dest.pathname + dest.search))
        throw Error('Robots exclusion')
      const r = await read(dest, signal)
      if (r.status >= 300 && r.status < 400 && r.location) {
        dest = publicUrl(r.location, dest)
        continue
      }
      if (r.status !== 200 || !r.type.includes('text/html')) throw Error('No HTML')
      return { ...content(r.body), url: dest }
    }
    throw Error('Too many redirects')
  }
  const home = await page(url)
  url = home.url
  const brand = norm(name)
    .split(' ')
    .filter(
      (w) =>
        ![
          'dental',
          'dentist',
          'dentists',
          'clinic',
          'practice',
          'centre',
          'center',
          'the',
          'and',
          'sydney',
          'australia',
        ].includes(w),
    )
  if (
    !norm(home.text).includes(norm(name)) &&
    !(brand.length && brand.every((w) => norm(home.text).split(' ').includes(w)))
  )
    return null
  const contact = home.links.find((l) => {
    try {
      const dest = publicUrl(l, url)
      return dest.origin === url.origin && /contact/i.test(dest.pathname) && dest.href !== url.href
    } catch {
      return false
    }
  })
  function published(p: typeof home) {
    const linked = p.links.filter((l) => /^mailto:/i.test(l)).map((l) => l.slice(7).split('?')[0])
    return [...linked, ...(p.text.match(emailRx) ?? [])]
      .map((v) => v.toLowerCase())
      .find(
        (v) =>
          /^[\w.+%-]+@[\w.-]+\.[a-z]{2,}$/.test(v) &&
          !/@(?:example\.|sentry\.)|\.(png|jpg|webp)$/.test(v) &&
          v.split('@')[1] === host,
      )
  }
  let email = published(home)
  if (email) return { email, source: url.href }
  if (!contact) return null
  const other = await page(publicUrl(contact, url))
  email = published(other)
  return email ? { email, source: other.url.href } : null
}
