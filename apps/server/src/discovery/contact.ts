import { researchChartPeople } from './research-chart.js'
import { linkedinPersonUrl, socialAccount, type SocialProfile } from '@briefavane/core'
import { parse, type DefaultTreeAdapterMap } from 'parse5'
import { publicUrl, readPage, type ReadPage } from './public-page.js'

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
const emailRx = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi
export function individualEmail(name: string, contact: string) {
  const parts = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z ]/g, '')
    .split(/ +/)
  const first = parts[0],
    last = parts.at(-1)!
  const aliases = new Set([
    first + last,
    first.charAt(0) + last,
    first + last.charAt(0),
    last + first,
  ])
  const mailboxes = [...new Set(contact.match(emailRx) || [])].filter((email) =>
    aliases.has(email.split('@')[0].toLowerCase().replace(/[._-]/g, '')),
  )
  return mailboxes.length === 1 ? mailboxes[0] : undefined
}
// A first-name mailbox needs an explicit person-to-contact association.
export function attributedEmail(name: string, contact: string) {
  const full = individualEmail(name, contact)
  if (full) return full
  const first = name.trim().split(/\s+/)[0].normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  const addresses = [...new Set((contact.match(emailRx) || []).map((v) => v.toLowerCase()))]
  if (first.length >= 3 && addresses.length === 1 && addresses[0].split('@')[0] === first)
    return addresses[0]
}
function content(html: string, source: URL) {
  const words: string[] = [],
    links: string[] = []
  const staff: { name: string; role: string; email?: string; profile?: string; phone?: string }[] =
    []
  const implantLinks: string[] = []
  const contactLinks: string[] = []
  const identityLinks: string[] = []
  const footerProfiles = new Map<string, Set<string>>()
  const metadata: unknown[] = []
  function labelText(n: DefaultTreeAdapterMap['node']): string {
    if ('value' in n) return n.value
    return 'childNodes' in n ? n.childNodes.map(labelText).join(' ') : ''
  }
  function contactText(node: DefaultTreeAdapterMap['node']): string {
    if ('tagName' in node && node.tagName === 'a') {
      const href = node.attrs.find((a) => a.name === 'href')?.value || ''
      if (/^mailto:/i.test(href)) return labelText(node) + ' ' + href.slice(7).split('?')[0]
    }
    return 'childNodes' in node ? node.childNodes.map(contactText).join(' ') : labelText(node)
  }
  let listedNumbers: Map<string, number> | undefined
  function tableRows(table: DefaultTreeAdapterMap['element']) {
    const children = table.childNodes.flatMap((node) =>
      'tagName' in node && ['thead', 'tbody', 'tfoot'].includes(node.tagName)
        ? node.childNodes
        : [node],
    )
    let combinedContact = false
    let nameIndex = -1,
      roleIndex = -1,
      emailIndex = -1
    for (const row of children) {
      if (!('tagName' in row) || row.tagName !== 'tr' || staff.length >= 200) continue
      const cells = row.childNodes.filter(
        (cell) => 'tagName' in cell && ['td', 'th'].includes(cell.tagName),
      )
      const labels = cells.map((cell) => labelText(cell).replace(/\s+/g, ' ').trim())
      const normalized = labels.map((text) => text.toLowerCase())
      if (normalized[0] === 'name & position' && normalized[1] === 'contact') {
        combinedContact = true
        continue
      }
      if (combinedContact && cells.length === 2) {
        const identity =
          /^(?:(?:Mr|Mrs|Ms|Dr)\.?\s+)?([\p{Lu}][\p{L}’'.-]*(?:\s+[\p{Lu}][\p{L}’'.-]*){1,4})\s+[-–]\s+(.{2,80})$/u.exec(
            labels[0],
          )
        if (!identity || !('childNodes' in cells[1])) continue
        if (!listedNumbers) {
          listedNumbers = new Map()
          for (const [, num] of html.matchAll(/href\s*=\s*["']tel:(\+[1-9]\d{6,14})["']/gi))
            listedNumbers.set(num, (listedNumbers.get(num) || 0) + 1)
        }
        const phone = cells[1].childNodes
          .flatMap((node, i, siblings) => {
            if (
              !siblings[i - 1] ||
              !/(?:tel|phone|mobile|direct):\s*$/i.test(labelText(siblings[i - 1]))
            )
              return []
            if (!('tagName' in node) || node.tagName !== 'a') return []
            const href = node.attrs.find((a) => a.name === 'href')?.value || ''
            return /^tel:\+[1-9]\d{6,14}$/.test(href) ? [href.slice(4)] : []
          })
          .find((number) => listedNumbers?.get(number) === 1)
        staff.push({
          name: identity[1],
          role: identity[2],
          email: attributedEmail(identity[1], contactText(cells[1])),
          phone,
        })
        continue
      }
      const header = normalized.findIndex((text) =>
        ['name', 'employee', 'staff name', 'full name'].includes(text),
      )
      if (header >= 0) {
        nameIndex = header
        roleIndex = normalized.findIndex((text) =>
          ['title', 'role', 'position', 'job title'].includes(text),
        )
        emailIndex = normalized.findIndex((text) =>
          ['email', 'e-mail', 'email address', 'work email'].includes(text),
        )
        continue
      }
      // Some staff directories render the headers in JavaScript. Accept their
      // conventional column order only when this row independently identifies the person.
      if (
        nameIndex < 0 &&
        table.attrs.some(
          (a) => ['class', 'id'].includes(a.name) && /(?:staff|directory|employees)/i.test(a.value),
        ) &&
        labels[0] &&
        cells[2] &&
        individualEmail(labels[0], contactText(cells[2])) &&
        /\b(?:director|officer|manager|head|coordinator|specialist|vp|president|analyst|assistant)\b/i.test(
          labels[1] || '',
        )
      ) {
        const candidate = labels[0]
        if (
          /^[\p{Lu}][\p{L}’'.-]*(?:\s+[\p{Lu}][\p{L}’'.-]*){1,4}$/u.test(candidate) &&
          labels[1].length <= 90
        )
          staff.push({
            name: candidate,
            role: labels[1],
            email: individualEmail(candidate, contactText(cells[2])),
          })
        continue
      }
      const name = labels[nameIndex]?.replace(/\s*\([^)]*@[^)]*\)$/, '').trim()
      const role = labels[roleIndex]
      if (
        !name ||
        !role ||
        role.length > 90 ||
        !/^[\p{Lu}][\p{L}’'.-]*(?:\s+[\p{Lu}][\p{L}’'.-]*){1,4}$/u.test(name)
      )
        continue
      const contact = cells[emailIndex] || cells[nameIndex]
      staff.push({ name, role, email: attributedEmail(name, contactText(contact)) })
    }
  }
  function inSocialFooter(link: DefaultTreeAdapterMap['element'], platform: string) {
    let node: DefaultTreeAdapterMap['node'] | null = link
    const labels = [
      labelText(link),
      ...link.attrs
        .filter((a) => a.name === 'aria-label' || a.name === 'title')
        .map((a) => a.value),
    ]
    const brand = source.hostname.replace(/^www\./, '').split('.')[0]
    const profileLabel = platform.toLowerCase()
    let socialGroup = labels.some((label) => {
        const text = label.trim().toLowerCase().replace(/’/g, "'")
        return (
          text === profileLabel || text === 'link to ' + brand + "'s " + profileLabel + ' account'
        )
      }),
      footer = false
    while (node && 'tagName' in node) {
      if (node.tagName === 'article') return false
      const labels = node.attrs
        .filter((a) => ['class', 'id', 'aria-label', 'data-testid'].includes(a.name))
        .map((a) => a.value)
        .join(' ')
      if (/(?:credit|sponsor|partner|author|share|designer)/i.test(labels)) return false
      if (/social|follow[ -]?us|suivez-nous|folgen sie uns/i.test(labels)) socialGroup = true
      if (
        node.tagName === 'footer' ||
        node.attrs.some((a) => a.name === 'role' && a.value === 'contentinfo')
      )
        footer = true
      node = node.parentNode
    }
    return footer && socialGroup
  }
  function visit(n: DefaultTreeAdapterMap['node']) {
    if (
      source.hostname === 'theorg.com' &&
      'tagName' in n &&
      n.tagName === 'script' &&
      n.attrs.some((a) => a.name === 'id' && a.value === '__NEXT_DATA__')
    ) {
      try {
        const props = JSON.parse(labelText(n)).props.pageProps
        const company = props.initialCompany
        if (
          company?.private === false &&
          source.pathname === '/org/' + company.slug &&
          typeof company.social?.websiteUrl === 'string' &&
          Array.isArray(props.initialTeams)
        ) {
          const employee = []
          for (const team of props.initialTeams) {
            if (team?.__typename !== 'Team' || !Array.isArray(team.members)) continue
            for (const member of team.members) {
              if (
                member?.__typename !== 'LightPosition' ||
                member.isAdviser !== false ||
                typeof member.role !== 'string' ||
                typeof member.fullName !== 'string'
              )
                continue
              if (!/^[\p{L}’'-]+(?: [\p{L}.’'-]+)* [\p{L}’'-]{2,}$/u.test(member.fullName.trim()))
                continue
              employee.push({ '@type': 'Person', name: member.fullName, jobTitle: member.role })
            }
          }
          metadata.push({ '@type': 'Organization', url: company.social.websiteUrl, employee })
        }
      } catch {
        /* The publisher can omit the roster. */
      }
    }
    if (
      'tagName' in n &&
      n.tagName === 'script' &&
      metadata.length < 24 &&
      n.attrs.some((a) => a.name === 'type' && a.value.toLowerCase() === 'application/ld+json')
    ) {
      try {
        metadata.push(JSON.parse(labelText(n)))
      } catch {
        /* Other page evidence remains available. */
      }
    }
    if ('tagName' in n && ['script', 'style', 'noscript', 'template'].includes(n.tagName)) return
    if (
      source.hostname === 'forwarderdata.com' &&
      source.pathname.startsWith('/company/') &&
      'childNodes' in n &&
      n.childNodes.some(
        (c) =>
          'attrs' in c && c.attrs.some((a) => a.name === 'class' && a.value === 'company-title'),
      )
    ) {
      let field = ''
      let person: (typeof staff)[number] | undefined
      for (const child of n.childNodes) {
        if (!('attrs' in child)) continue
        const cls = child.attrs.find((a) => a.name === 'class')?.value
        const value = labelText(child).trim()
        if (cls === 'company-title') field = value
        else if (cls === 'company-content') {
          if (field === 'Name:') {
            person = { name: value.replace(/^(Mr|Ms|Mrs|Dr)\.?\s+/i, ''), role: '' }
            if (person.name) staff.push(person)
          } else if (person && field === 'Title:') person.role = value
          else if (
            person &&
            ['Direct Line:', 'Mobile:'].includes(field) &&
            !person.phone &&
            /^[+\d][\d(). +-]{6,30}$/.test(value) &&
            value.replace(/\D/g, '').length >= 7
          )
            person.phone = value
          field = ''
        }
      }
    }
    if ('tagName' in n && n.tagName === 'p' && staff.length < 200) {
      const split = n.childNodes.findIndex((child) => 'tagName' in child && child.tagName === 'br')
      if (split > 0) {
        const line = (nodes: typeof n.childNodes) =>
          nodes.map(labelText).join(' ').replace(/\s+/g, ' ').trim()
        const identity =
          /^([\p{Lu}][\p{L}'’.-]*(?: [\p{Lu}][\p{L}'’.-]*){1,4})\s+[-–—]\s+([\p{L}][\p{L} &/-]{1,79})$/u.exec(
            line(n.childNodes.slice(0, split)),
          )
        const number =
          /^(?:t[eé]l(?:[eé]phone)?|phone|mobile|direct(?: line)?)\s*[.:]?\s*(\+[1-9][\d ().-]*\d)(?=\s|$)/i.exec(
            line(n.childNodes.slice(split + 1)),
          )
        if (
          identity &&
          number &&
          /\b(?:director|manager|officer|head|president|coordinator|engineer|specialist|partner|lead|consultant)\b/i.test(
            identity[2],
          )
        ) {
          const digits = number[1].replace(/\D/g, '')
          if (digits.length >= 7 && digits.length <= 15)
            staff.push({
              name: identity[1],
              role: identity[2],
              phone: '+' + digits,
              email: attributedEmail(identity[1], contactText(n)),
            })
        }
      }
    }
    if ('tagName' in n && n.tagName === 'table') tableRows(n)
    // Portrait rosters can label both the name and the title as paragraphs.
    if ('tagName' in n && n.tagName === 'li' && staff.length < 200) {
      const portraits: string[] = [],
        labels: string[] = []
      function fields(node: DefaultTreeAdapterMap['node']) {
        if (!('tagName' in node)) return
        if (node.tagName === 'li' && node !== n) return
        if (node.tagName === 'img') {
          const alt = node.attrs.find((a) => a.name === 'alt')?.value.trim()
          if (alt) portraits.push(alt)
        }
        if (node.tagName === 'p') labels.push(labelText(node).trim())
        else node.childNodes.forEach(fields)
      }
      fields(n)
      const [name, role] = labels
      if (
        labels.length === 2 &&
        portraits.length === 1 &&
        /^\p{Lu}[\p{L}’'.-]*(?:\s+\p{Lu}[\p{L}’'.-]*){1,4}$/u.test(name) &&
        portraits[0].replace(/^portrait of /i, '').toLowerCase() === name.toLowerCase() &&
        role.length > 0 &&
        role.length <= 90
      )
        staff.push({ name, role })
    }
    // Many published leadership cards use two labeled sibling elements rather
    // than headings. Keep the identity and role inside the same staff card.
    if ('tagName' in n && staff.length < 200) {
      const classes = (n.attrs.find((a) => a.name === 'class')?.value || '').split(/\s+/)
      if (
        classes.some((c) =>
          /^(?:leadership|staff|executive|team|member|employee|person)(?:[-_]+(?:member|person|employee))?[-_]+(?:card|bio|item|profile)$/i.test(
            c,
          ),
        )
      ) {
        const fields = n.childNodes.flatMap((child) => {
          if (!('attrs' in child)) return []
          return [
            {
              label: child.attrs.find((a) => a.name === 'class')?.value || '',
              text: labelText(child).replace(/\s+/g, ' ').trim(),
            },
          ]
        })
        const name = fields.find((f) => /(?:^|[-_])name(?:\s|$)/i.test(f.label))?.text
        const role = fields.find((f) =>
          /(?:^|[-_])(?:title|role|position)(?:\s|$)/i.test(f.label),
        )?.text
        if (
          name &&
          role &&
          role.length <= 90 &&
          /^[\p{Lu}][\p{L}’'.-]*(?:\s+[\p{Lu}][\p{L}’'.-]*){1,4}$/u.test(name)
        ) {
          // Only attach a mailbox attributed to this individual inside the same card.
          const profiles = new Set<string>()
          function collectProfiles(node: DefaultTreeAdapterMap['node']) {
            if ('tagName' in node && node.tagName === 'a') {
              const profile = linkedinPersonUrl(node.attrs.find((a) => a.name === 'href')?.value)
              if (profile) profiles.add(profile)
            }
            if ('childNodes' in node) node.childNodes.forEach(collectProfiles)
          }
          collectProfiles(n)
          staff.push({
            name,
            role,
            email: attributedEmail(name, contactText(n)),
            ...(profiles.size === 1 && { profile: [...profiles][0] }),
          })
        }
      }
    }
    if ('tagName' in n && /^h[2-6]$/.test(n.tagName) && staff.length < 200) {
      const name = labelText(n).trim()
      const anchor = n.childNodes.find((child) => 'tagName' in child && child.tagName === 'a')
      const mail =
        anchor &&
        'attrs' in anchor &&
        anchor.attrs.find((a) => a.name === 'href')?.value.match(/^mailto:([^?]+)(?:\?.*)?$/i)?.[1]
      if (
        (!mail || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) &&
        /^[\p{Lu}][\p{L}’'.-]*(?:\s+[\p{Lu}][\p{L}’'.-]*){1,4}$/u.test(name)
      ) {
        const siblings = n.parentNode && 'childNodes' in n.parentNode ? n.parentNode.childNodes : []
        const following = siblings.slice(siblings.indexOf(n) + 1).find((node) => 'tagName' in node)
        if (following && 'tagName' in following && following.tagName === 'p') {
          const title = labelText(following).replace(/\s+/g, ' ').trim()
          const expected = (name + ', ' + title).toLowerCase()
          function hasPortrait(node: DefaultTreeAdapterMap['node'], depth: number): boolean {
            if ('tagName' in node && node.tagName === 'img')
              return node.attrs.some(
                (a) => a.name === 'alt' && a.value.toLowerCase().trim() === expected,
              )
            return (
              depth > 0 &&
              'childNodes' in node &&
              node.childNodes.some((child) => hasPortrait(child, depth - 1))
            )
          }
          if (title && title.length <= 90 && siblings.some((node) => hasPortrait(node, 2)))
            staff.push({ name, role: title, email: mail || undefined })
        }
        // The smallest enclosing card must contain exactly the name and one short title.
        let parent = n.parentNode
        for (let depth = 0; parent && depth < 4; depth++) {
          const card = labelText(parent).replace(/\s+/g, ' ').trim()
          if (card !== name) {
            if (card.startsWith(name + ' ') && card.length < name.length + 90)
              staff.push({ name, email: mail || undefined, role: card.slice(name.length + 1) })
            break
          }
          parent = 'parentNode' in parent ? parent.parentNode : null
        }
      }
    }
    if (
      'tagName' in n &&
      (n.tagName === 'a' || n.tagName === 'link') &&
      n.attrs.some((a) => a.name === 'rel' && a.value.toLowerCase().split(/\s+/).includes('me'))
    ) {
      const href = n.attrs.find((a) => a.name === 'href')?.value
      if (href) identityLinks.push(href)
    }
    if ('value' in n) words.push(n.value)
    if ('tagName' in n && n.tagName === 'a') {
      const href = n.attrs.find((a) => a.name === 'href')?.value
      if (href) {
        const absolute = href.startsWith('//') ? 'https:' + href : href
        links.push(absolute)
        const profile = socialAccount(absolute)
        if (profile && inSocialFooter(n, profile.platform)) {
          const urls = footerProfiles.get(profile.platform) ?? new Set<string>()
          urls.add(profile.url)
          footerProfiles.set(profile.platform, urls)
        }
        const label = labelText(n).replace(/\s+/g, ' ').trim()
        if (
          /^(?:contact(?: us|ez-nous|s|o)?|nous contacter|kontakt(?:ieren sie uns)?|impressum|contatti|fale conosco)$/i.test(
            label,
          )
        )
          contactLinks.push(href)
        if (/^(?:advanced )?dental implants?(?: solutions)?$/i.test(label)) implantLinks.push(href)
      }
    }
    if ('childNodes' in n) n.childNodes.forEach(visit)
  }
  const doc = parse(html)
  visit(doc)
  for (const urls of footerProfiles.values()) if (urls.size === 1) identityLinks.push(...urls)
  return {
    text: words.join(' ').replace(/\s+/g, ' '),
    links,
    implantLinks,
    ...(identityLinks.length ? { identityLinks } : {}),
    ...(contactLinks.length ? { contactLinks } : {}),
    metadata,
    staff,
    ...(source.hostname === 'research.crustdata.com'
      ? { chartPeople: researchChartPeople(doc) }
      : {}),
  }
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
  const matches = (a: string) =>
    a !== '*' && !!a && ('nicehunchresearch'.includes(a) || 'briefavaneresearch'.includes(a))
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
export function profileEvidence(
  name: string,
  pages: { links: string[]; identityLinks?: string[]; url: URL }[],
  directoryProfiles: string[] = [],
) {
  const key = (value: string) =>
    value
      .normalize('NFKD')
      .toLowerCase()
      .replace(/\p{M}/gu, '')
      .replace(/[^\p{L}\p{N}]/gu, '')
  const brand = key(name)
  const corroborated = new Set(directoryProfiles.map((url) => url.toLowerCase()))
  const profiles = new Map<string, SocialProfile>()
  for (const page of pages) {
    const declared = new Set(page.identityLinks)
    for (const href of [...page.links, ...declared]) {
      const account = socialAccount(href)
      if (
        !account ||
        (!declared.has(href) &&
          !corroborated.has(account.url.toLowerCase()) &&
          (!brand || key(account.handle) !== brand))
      )
        continue
      profiles.set(account.url, {
        platform: account.platform,
        url: account.url,
        source: page.url.href,
        checked: new Date().toISOString(),
      })
    }
  }
  return profiles.size ? { socials: [...profiles.values()] } : {}
}
export function publisherReader(
  site: URL,
  signal: AbortSignal,
  read: ReadPage = readPage,
  allowSiteMove = false,
  pdfText?: (bytes: Buffer, signal: AbortSignal) => Promise<string>,
) {
  let host = site.hostname.replace(/^www\./, '')
  let movedOrigin: string | undefined
  const approved = new Map<string, string>()
  return async function page(start: URL) {
    let dest = start
    for (let hop = 0; hop < 4; hop++) {
      if (dest.hostname.replace(/^www\./, '') !== host) throw Error('Unrelated host')
      if (!approved.has(dest.origin)) {
        let policyUrl = new URL('/robots.txt', dest)
        let robots = await read(policyUrl, signal)
        for (
          let redirects = 0;
          robots.status >= 300 && robots.status < 400 && robots.location && redirects < 4;
          redirects++
        ) {
          const next = publicUrl(robots.location, policyUrl)
          const permanentMove =
            allowSiteMove &&
            dest.pathname === '/' &&
            !dest.search &&
            policyUrl.origin === site.origin &&
            [301, 308].includes(robots.status) &&
            next.pathname === '/robots.txt' &&
            !next.search
          if (permanentMove) movedOrigin = next.origin
          const samePolicyDirectory =
            next.origin === policyUrl.origin && next.pathname.startsWith('/robots.txt/')
          policyUrl = next
          if (
            (policyUrl.hostname.replace(/^www\./, '') !== host &&
              policyUrl.origin !== movedOrigin) ||
            (policyUrl.pathname !== '/robots.txt' && !samePolicyDirectory)
          )
            throw Error('Robot access unavailable')
          robots = await read(policyUrl, signal)
        }
        if (robots.status !== 404 && robots.status !== 410 && robots.status !== 200)
          throw Error('Robot access unavailable')
        const policy = robots.status === 200 ? robots.body : ''
        approved.set(dest.origin, policy)
        approved.set(policyUrl.origin, policy)
      }
      if (!permits(approved.get(dest.origin) ?? '', dest.pathname + dest.search))
        throw Error('Robots exclusion')
      const r = await read(dest, signal)
      if (r.status >= 300 && r.status < 400 && r.location) {
        const next = publicUrl(r.location, dest)
        if (
          dest.origin === site.origin &&
          dest.pathname === '/' &&
          !dest.search &&
          [301, 308].includes(r.status) &&
          next.origin === movedOrigin
        )
          host = next.hostname.replace(/^www\./, '')
        dest = next
        continue
      }
      if (
        r.status === 200 &&
        pdfText &&
        r.type.toLowerCase().includes('application/pdf') &&
        r.body.startsWith('%PDF-')
      ) {
        return {
          ...content('', dest),
          url: dest,
          text: await pdfText(Buffer.from(r.body, 'latin1'), signal),
        }
      }
      if (r.status !== 200 || !r.type.includes('text/html')) throw Error('No HTML')
      return { ...content(r.body, dest), url: dest }
    }
    throw Error('Too many redirects')
  }
}
export function employerMailboxOn(
  name: string,
  host: string,
  page: Awaited<ReturnType<ReturnType<typeof publisherReader>>>,
) {
  const tokens = (s: string) =>
    s
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  const requested = tokens(name)
  const parts = requested.split(' ')
  // A staff roster may print a middle initial omitted from the brief.
  const matches = (page.staff || []).filter(({ name: listed }) => {
    const identity = tokens(listed).split(' ')
    return (
      identity.join(' ') === requested ||
      (parts.length === 2 &&
        identity.length === 3 &&
        /^\p{L}$/u.test(identity[1]) &&
        identity[0] === parts[0] &&
        identity[2] === parts[1])
    )
  })
  if (new Set(matches.map((person) => tokens(person.name))).size > 1) return
  const staffEmails = matches
    .filter((person) => person.email?.toLowerCase().split('@')[1] === host)
    .map((person) => person.email)
  const staffEmail = attributedEmail(name, staffEmails.join(' '))
  if (staffEmail) return { email: staffEmail.toLowerCase(), source: page.url.href }
  if (!matches.length && !(' ' + tokens(page.text) + ' ').includes(' ' + requested + ' ')) return
  // Common staff listings explicitly pair a full name and a short mailbox.
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const paired = [
    ...page.text.matchAll(
      new RegExp(
        '(?:^|[^\\p{L}\\p{N}])' +
          escapedName +
          '\\s*\\(\\s*([\\w.+%-]+@[\\w.-]+\\.[a-z]{2,})\\s*\\)',
        'giu',
      ),
    ),
  ].map((m) => m[1].toLowerCase())
  const exact = attributedEmail(
    name,
    paired.filter((email) => email.split('@')[1] === host).join(' '),
  )
  if (exact) return { email: exact.toLowerCase(), source: page.url.href }
  const linked = page.links
    .filter((link) => /^mailto:/i.test(link))
    .map((link) => link.slice(7).split('?')[0])
  const candidates = [
    ...linked,
    ...(page.text.match(/[\w.+%-]+@[\w.-]+\.[a-z]{2,}/gi) ?? []),
  ].filter((email) => email.toLowerCase().split('@')[1] === host)
  const email = individualEmail(name, candidates.join(' '))
  if (
    email &&
    !(page.staff || []).some(
      (person) => !matches.includes(person) && individualEmail(person.name, email),
    )
  )
    return { email: email.toLowerCase(), source: page.url.href }
}

export async function checkClinic(
  name: string,
  site: string,
  signal: AbortSignal,
  read: ReadPage = readPage,
  expectedEmail?: string,
) {
  let url = publicUrl(site)
  const host = url.hostname.replace(/^www\./, '')
  const page = publisherReader(url, signal, read)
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
  // Accept a first-party service listing, not a generic mention in a blog or testimonial.
  const implantListing = home.implantLinks.some((href) => {
    try {
      const target = publicUrl(href, url)
      return (
        target.origin === url.origin &&
        /^\/(?:(?:services|treatments|our-services|our-treatments|dental-services)\/)?(?:advanced[-_])?dental[-_]implants?(?:[-_]solutions)?(?:-(?:chatswood|sydney)(?:-nsw)?)?(?:\.html?)?\/?$/i.test(
          target.pathname,
        )
      )
    } catch {
      return false
    }
  })
  const serviceEvidence = implantListing ? { implantSource: url.href } : {}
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
          v.split('@')[1] === host &&
          (!expectedEmail || v === expectedEmail.toLowerCase()),
      )
  }
  function contactProof(email: string, contactPage: typeof home) {
    const numbers = new Set<string>()
    for (const href of contactPage.links) {
      if (!/^tel:/i.test(href)) continue
      const phone = href
        .slice(4)
        .replace(/[\s().-]/g, '')
        .replace(/^\+61/, '0')
      if (/^0[23478]\d{8}$/.test(phone) || /^(1300|1800)\d{6}$/.test(phone)) numbers.add(phone)
    }
    const [phone] = numbers
    return {
      email,
      source: contactPage.url.href,
      ...(numbers.size === 1 && { phone }),
      ...profileEvidence(name, contactPage === home ? [home] : [home, contactPage]),
      ...serviceEvidence,
    }
  }
  const email = published(home)
  if (email) return contactProof(email, home)
  if (!contact) return null
  const other = await page(publicUrl(contact, url))
  const otherEmail = published(other)
  return otherEmail ? contactProof(otherEmail, other) : null
}
