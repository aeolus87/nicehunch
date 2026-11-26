import { socialAccount } from '@briefavane/core'
import { companyPosts, readBluesky } from './company-posts.js'
import type { Lead } from '../leads/lead.model.js'

export function creatorBrief(prompt: string) {
  const m =
    /^screen (?:these )?bluesky (?:creators|accounts) (.+?) for partnership fit[.!?]?$/i.exec(
      prompt.trim(),
    )
  if (!m) return
  const raw = m[1]
    .toLowerCase()
    .replace(/,? and /g, ',')
    .split(',')
    .map((s) => s.trim().replace(/^@/, ''))
  if (
    !raw.length ||
    raw.length > 10 ||
    raw.some(
      (s) =>
        !/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(s) ||
        socialAccount('https://bsky.app/profile/' + s)?.handle !== s,
    )
  )
    return
  return [...new Set(raw)]
}

export function creatorContact(bio: string) {
  const fields = bio.split(/(?:[\n|•]+|\s+\/\s+)/).map((line) => line.trim())
  const emails = new Set<string>()
  const phones = new Set<string>()
  for (const field of fields) {
    const email =
      /^(?:(?:📧|💌)\s*:?\s*|e-?mail\s+|get in touch(?: at)?\s+|(?:contact(?: me)?|(?:business |work |booking |commission |partnership )?(?:e-?mail|inquir(?:y|ies)|enquir(?:y|ies))|bookings?|commissions?)\s*(?::|[-–→]|at\b)\s*)([\w.%+-]+@[\w.-]+\.[a-z]{2,})[.!]?\s*$/i.exec(
        field,
      )?.[1]
    const invited =
      /^email\s+([\w.%+-]+@[\w.-]+\.[a-z]{2,})\s+for (?:bookings|commissions|business inquiries)[.!]?$/i.exec(
        field,
      )?.[1] ||
      /\bI(?:'d|’d| would) be delighted to be contacted at ([\w.%+-]+@[\w.-]+\.[a-z]{2,}) to (?:ask|enquire|inquire) about [a-z -]{1,50}work[.!]?$/i.exec(
        field,
      )?.[1]
    if (email || invited) emails.add((email || invited)!.toLowerCase())
    const phone =
      /^(?:business (?:phone|tel)|booking (?:phone|line)|work phone)\s*:\s*(\+?[\d(][\d ().-]{6,25}\d)\s*$/i.exec(
        field,
      )?.[1]
    if (phone && /^\d{7,15}$/.test(phone.replace(/\D/g, ''))) phones.add(phone)
  }
  return {
    email: emails.size === 1 ? [...emails][0] : undefined,
    phone: phones.size === 1 ? [...phones][0] : undefined,
  }
}

export function creatorFits(
  followers: number | undefined,
  privateAccount: boolean | undefined,
  posts: number,
  engagement: number | undefined,
) {
  return (
    privateAccount === false &&
    Number.isSafeInteger(followers) &&
    followers! > 10000 &&
    posts > 0 &&
    Number.isFinite(engagement) &&
    engagement! > 1
  )
}

export async function screenCreators(
  handles: string[],
  signal: AbortSignal,
  read = readBluesky,
  range?: { min: number; max: number; engagement?: number },
) {
  const rows: Lead[] = [],
    sources: { url: string; title: string; description: string }[] = [],
    warnings: string[] = []
  const results = await Promise.allSettled(
    handles.map(async (handle) => {
      const url = new URL('https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile')
      url.searchParams.set('actor', handle)
      const profile = await read(url, signal)
      if (
        profile.handle !== handle ||
        typeof profile.did !== 'string' ||
        !Number.isSafeInteger(profile.followersCount) ||
        profile.followersCount < 0 ||
        profile.labels?.some((l: { val: string }) =>
          ['!hide', '!warn', '!no-unauthenticated'].includes(l.val),
        )
      )
        throw Error()
      const followers: number = profile.followersCount
      const source = 'https://bsky.app/profile/' + handle
      let detail = followers + ' followers'
      let keep = range ? followers >= range.min && followers <= range.max : false
      if (!range || range.engagement !== undefined) {
        const sample = await companyPosts(
          { domain: handle, limit: 12 },
          signal,
          read,
          Date.now(),
          true,
        )
        if (
          sample.warnings.length ||
          sample.sources.some(
            (s) =>
              s.interactions === undefined ||
              !s.url.startsWith('https://bsky.app/profile/' + profile.did + '/post/'),
          )
        )
          throw Error()
        const posts = sample.sources.length
        const engagement =
          posts && followers
            ? (100 * sample.sources.reduce((n, s) => n + s.interactions!, 0)) / posts / followers
            : undefined
        keep = range
          ? keep && engagement !== undefined && engagement > range.engagement!
          : creatorFits(followers, false, posts, engagement)
        detail +=
          ' · ' +
          posts +
          ' recent original posts' +
          (engagement === undefined ? '' : ' · ' + engagement.toFixed(2) + '% average engagement')
      }
      return {
        handle,
        source,
        detail,
        keep,
        did: profile.did as string,
        contact: creatorContact(typeof profile.description === 'string' ? profile.description : ''),
      }
    }),
  )
  for (const [i, r] of results.entries()) {
    if (r.status === 'rejected') {
      warnings.push('Could not assess @' + handles[i] + '.')
      continue
    }
    const { handle, source, detail, keep, did, contact } = r.value
    sources.push({
      url: source,
      title: '@' + handle,
      description: (keep ? 'Keep' : 'Skip') + ' · ' + detail,
    })
    if (keep)
      rows.push({
        id: 'bluesky-creator-' + did,
        name: '@' + handle,
        market: '',
        address: '',
        kind: 'Creator partnership prospect',
        ...contact,
        ...(contact.phone && { phoneSource: source }),
        socials: [{ platform: 'Bluesky', url: source, source, checked: new Date().toISOString() }],
        source,
        signal: detail,
        checked: new Date().toISOString(),
      })
  }
  return {
    mode: 'web' as const,
    criteria: {
      market: 'Bluesky',
      category: 'Public creators over 10,000 followers and 1% engagement',
      contact: 'Public profile',
    },
    screened: handles.length,
    rows,
    sources,
    warnings,
  }
}
