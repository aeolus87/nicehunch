import { profileEvidence, publisherReader } from './contact.js'
import { publicUrl } from './public-page.js'

export type ChannelRule = 'email' | 'phone' | 'either' | 'both'
type IdentityCheck = (text: string, links: string[]) => boolean

function structuredContacts(
  metadata: unknown[],
  identifies: IdentityCheck | undefined,
  host: string,
) {
  const object = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === 'object' && !Array.isArray(v)
  const list = (v: unknown): unknown[] => (v == null ? [] : Array.isArray(v) ? v : [v])
  const strings = (v: unknown) => list(v).filter((s): s is string => typeof s === 'string')
  const emails: string[] = []
  const numbers: string[] = []
  const identityLinks: string[] = []
  for (const entry of metadata.flatMap(list)) {
    for (const org of object(entry) && entry['@graph'] ? list(entry['@graph']) : [entry]) {
      if (
        !object(org) ||
        !strings(org['@type']).some((t) =>
          /^(?:Organization|LocalBusiness|Store|BookStore|Bakery|CafeOrCoffeeShop|Restaurant|Dentist|Hotel|Plumber|Pharmacy|HairSalon|FoodEstablishment)$/i.test(
            t,
          ),
        )
      )
        continue
      if (!identifies && typeof org.url !== 'string') continue
      if (typeof org.url === 'string') {
        try {
          if (
            publicUrl(org.url, new URL('https://' + host)).hostname.replace(/^www\./, '') !== host
          )
            continue
        } catch {
          continue
        }
      }
      const locality = list(org.address)
        .filter(object)
        .flatMap((a) => strings(a.addressLocality))
      const phones = strings(org.telephone).map((t) => 'tel:' + t)
      if (identifies && !identifies([...strings(org.name), ...locality].join(' '), phones)) continue
      identityLinks.push(...strings(org.sameAs))
      const points = list(org.contactPoint)
        .filter(object)
        .filter(
          (c) =>
            !c.contactType ||
            /^(?:customer service|sales|general|information|reservations)$/i.test(
              String(c.contactType),
            ),
        )
      numbers.push(...strings(org.telephone), ...points.flatMap((c) => strings(c.telephone)))
      emails.push(...strings(org.email), ...points.flatMap((c) => strings(c.email)))
    }
  }
  return { numbers, emails: emails.map((e) => e.replace(/^mailto:/i, '')), identityLinks }
}
export async function businessContact(
  website: string,
  rule: ChannelRule | 'social',
  signal: AbortSignal,
  reader = publisherReader,
  offering?: RegExp,
  identifies?: (text: string, links: string[]) => boolean,
  businessName?: string,
  requestedPlatform?: string,
  directoryProfiles?: string[],
) {
  const site = publicUrl(website.includes('://') ? website : 'https://' + website)
  const host = site.hostname.replace(/^www\./, '')
  const read = reader(site, signal)
  const home = await read(site)
  if (offering && !offering.test(home.text)) return
  const identifiedHome = identifies?.(home.text, home.links)
  const brandKey = (v: string) =>
    v
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
  const brand = brandKey(businessName ?? '')
  const alternativeMailboxes = new Set(
    home.links
      .filter((link) => /^mailto:(?:hi|hello|info|contact|support|sales)@/i.test(link))
      .map((link) => link.slice(7).split('?')[0].toLowerCase())
      .filter((email) => email.split('@')[1] !== host),
  )
  const terms: URL[] = []
  const contacts: URL[] = []
  const pricingPages: URL[] = []
  const companyPages: URL[] = []
  const labeled = new Set(home.contactLinks ?? [])
  for (const href of home.links) {
    try {
      const url = publicUrl(href, home.url)
      if (url.hostname.replace(/^www\./, '') !== host) continue
      if (
        alternativeMailboxes.size &&
        /\/(?:terms|terms-of-use|terms-and-conditions)\/?$/i.test(url.pathname)
      )
        terms.push(url)
      else if (
        labeled.has(href) ||
        /\/(?:[a-z]{2}\/)?(?:contacts?(?:-us|-sales|-and-information)?|kontakt|impressum|nous-contacter|sales|contato|contacto|fale-conosco)\/?$/i.test(
          url.pathname,
        )
      )
        contacts.push(url)
      else if (/\/(?:pricing|enterprise|plans)\/?$/i.test(url.pathname)) pricingPages.push(url)
      else if (/\/(?:about(?:-us)?|company|support|help|partnerships)\/?$/i.test(url.pathname))
        companyPages.push(url)
    } catch {
      /* Non-web contact links are inspected below. */
    }
  }
  const pages = new Map(
    [home.url, ...terms.slice(0, 1), ...contacts, ...pricingPages, ...companyPages].map((url) => [
      url.href,
      url,
    ]),
  )
  const profilePages: Parameters<typeof profileEvidence>[1] = []
  let publishedEmail: { email: string; source: string } | undefined
  let previousPhone: { phone: string; source: string } | undefined
  let unreadable: unknown
  for (const url of [...pages.values()].slice(0, 4)) {
    const page =
      url === home.url
        ? home
        : await read(url).catch((error) => {
            unreadable = error
            return undefined
          })
    if (!page) continue
    const structured = structuredContacts(page.metadata, identifies, host)
    const visibleMatch = !identifies || identifiedHome || identifies(page.text, page.links)
    if (
      !visibleMatch &&
      !structured.emails.length &&
      !structured.numbers.length &&
      !structured.identityLinks.length
    )
      continue
    const linked = page.links
      .filter((l) => /^mailto:/i.test(l))
      .map((l) => l.slice(7).split('?')[0].toLowerCase())
    const emails = [
      ...(visibleMatch ? linked : []),
      ...structured.emails,
      ...((visibleMatch ? page.text : '')
        .replace(/([\w.+%-])\s*\[\s*(?:@|at)\s*\]\s*(?=[\w-]+\.)/gi, '$1@')
        .match(/[\w.+%-]+@[\w.-]+\.[a-z]{2,}/gi) ?? []),
    ]
    const contactSection = terms.some((term) => term.href === page.url.href)
      ? page.text
          .match(
            /\bcontact us\b.{0,180}?\be-?mail(?: address)?\s*:\s*([\w.+%-]+@[\w.-]+\.[a-z]{2,})/i,
          )?.[1]
          .toLowerCase()
      : undefined
    const email = emails
      .map((v) => v.toLowerCase())
      .find(
        (v) =>
          /^[\w.+%-]+@[\w.-]+\.[a-z]{2,}$/.test(v) &&
          (v.split('@')[1] === host ||
            (v === contactSection && alternativeMailboxes.has(v)) ||
            (identifies &&
              brand.length >= 4 &&
              (linked.includes(v) || structured.emails.some((e) => e.toLowerCase() === v)) &&
              /^(?:gmail|hotmail|outlook|yahoo)\.com$/.test(v.split('@')[1]) &&
              brandKey(v.split('@')[0]).includes(brand))) &&
          !/^(?:no[.-]?reply|privacy|dpo|abuse|security|legal|example|test|compliance|careers|jobs)(?:[.+_-]|@)/i.test(
            v,
          ),
      )
    const phone = [
      ...(visibleMatch ? page.links.filter((v) => /^tel:/i.test(v)).map((v) => v.slice(4)) : []),
      ...structured.numbers,
    ]
      .map((v) => v.replace(/[ ().-]/g, ''))
      .find((v) => /^\+?\d{7,15}$/.test(v))
    if (rule === 'both') {
      if (email && !publishedEmail) publishedEmail = { email, source: page.url.href }
      if (phone && !previousPhone) previousPhone = { phone, source: page.url.href }
    }
    if (businessName && (identifies || rule === 'social'))
      profilePages.push({
        url: page.url,
        links: visibleMatch ? page.links : [],
        identityLinks: [
          ...(visibleMatch ? (page.identityLinks ?? []) : []),
          ...structured.identityLinks,
        ],
      })
    const profiles =
      businessName && (identifies || rule === 'social')
        ? profileEvidence(businessName, profilePages, directoryProfiles)
        : {}
    if (requestedPlatform && rule === 'email' && email && !publishedEmail)
      publishedEmail = { email, source: page.url.href }
    if (requestedPlatform && !profiles.socials?.some((p) => p.platform === requestedPlatform))
      continue
    if (
      rule === 'social'
        ? profiles.socials?.length
        : rule === 'both'
          ? publishedEmail && previousPhone
          : rule === 'email'
            ? email || publishedEmail
            : rule === 'phone'
              ? phone
              : email || phone
    )
      return {
        email,
        phone,
        source: page.url.href,
        ...publishedEmail,
        ...(previousPhone && { phone: previousPhone.phone }),
        ...(previousPhone &&
          publishedEmail &&
          previousPhone.source !== publishedEmail.source && { phoneSource: previousPhone.source }),
        ...profiles,
      }
  }
  if (unreadable) throw unreadable
}
