import type { SocialProfile } from '@briefavane/core'
import { businessContact, type ChannelRule } from './business-contact.js'
import { publisherReader } from './contact.js'
import { publicUrl } from './public-page.js'
import type { Lead } from '../leads/lead.model.js'

function domainList(list: string) {
  const domains = new Set<string>()
  for (const token of list.split(/\s*,\s*(?:and\s+)?|\s+and\s+/i)) {
    if (!/^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}\/?$/i.test(token)) return
    try {
      domains.add(
        publicUrl(token.includes('://') ? token : 'https://' + token).hostname.replace(
          /^www\./,
          '',
        ),
      )
    } catch {
      return
    }
  }
  return [...domains]
}
type DomainPlan =
  | { domains: string[]; rule: ChannelRule }
  | { domains: string[]; rule: 'social'; platform?: SocialProfile['platform'] }

export function domainContactBrief(prompt: string): DomainPlan | undefined {
  const social =
    /^(?:find|show|get)(?: me)? (?:the )?(?:(facebook|instagram|linkedin|bluesky)(?: company| business)? (?:pages?|profiles?|accounts?)|(?:company |business )?social (?:profiles?|accounts?)) (?:for|of) (.+)$/i.exec(
      prompt.trim().replace(/[.!?]$/, ''),
    )
  if (social) {
    const domains = domainList(social[2])
    if (!domains) return
    const platform = (['Facebook', 'Instagram', 'LinkedIn', 'Bluesky'] as const).find(
      (name) => name.toLowerCase() === social[1]?.toLowerCase(),
    )
    return { domains, rule: 'social', platform }
  }
  const match =
    /^(?:find|show|get)(?: me)? (?:an? |the )?(?:public |published )?(?:business |company )?(email|phone)(?: number)?(?: (or|and) (email|phone)(?: number)?)? (?:for|at) (.+)$/i.exec(
      prompt.trim().replace(/[.!?]$/, ''),
    )
  if (!match) return
  const domains = domainList(match[4])
  if (!domains) return
  const channel = match[1].toLowerCase() as 'email' | 'phone'
  const rule: ChannelRule =
    !match[3] || match[3].toLowerCase() === channel
      ? channel
      : match[2].toLowerCase() === 'or'
        ? 'either'
        : 'both'
  return { domains, rule }
}

export async function domainContacts(
  plan: NonNullable<ReturnType<typeof domainContactBrief>>,
  signal: AbortSignal,
  reader = publisherReader,
) {
  const rows: Lead[] = []
  const warnings: string[] = []
  const pending = plan.domains.values()
  let screened = 0
  async function worker() {
    for (const domain of pending) {
      if (signal.aborted) {
        warnings.push(domain + ' exceeded the search deadline.')
        continue
      }
      screened++
      try {
        const found = await businessContact(
          domain,
          plan.rule,
          AbortSignal.any([signal, AbortSignal.timeout(16000)]),
          reader,
          undefined,
          undefined,
          plan.rule === 'social' ? domain.split('.')[0] : undefined,
          plan.rule === 'social' ? plan.platform : undefined,
        )
        if (!found) {
          warnings.push(
            domain +
              ' had no matching ' +
              (plan.rule === 'social' ? 'profile' : 'contact') +
              ' on the pages checked.',
          )
          continue
        }
        let channels = found
        if (plan.rule === 'social') {
          const relevant = (found.socials ?? []).filter(
            (profile) => !plan.platform || profile.platform === plan.platform,
          )
          const unique = [
            ...new Map(relevant.map((profile) => [profile.url.toLowerCase(), profile])).values(),
          ]
          const confirmed = unique.filter(
            (profile) =>
              !unique.some((other) => other !== profile && other.platform === profile.platform),
          )
          if (confirmed.length < unique.length)
            warnings.push(domain + ' lists conflicting company profiles for the same platform.')
          if (!confirmed.length) continue
          channels = {
            source: confirmed[0].source,
            socials: confirmed,
            email: undefined,
            phone: undefined,
          }
        }
        rows.push({
          id: 'business-domain-' + domain,
          name: domain,
          kind: 'Business',
          address: '',
          market: '',
          businessWebsite: 'https://' + domain,
          checked: new Date().toISOString(),
          signal:
            plan.rule === 'social'
              ? 'Company profile linked by the employer website.'
              : 'Published business contact on the company website.',
          ...channels,
        })
      } catch {
        warnings.push(domain + ' could not be checked.')
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, plan.domains.length) }, worker))
  rows.sort((a, b) => plan.domains.indexOf(a.name) - plan.domains.indexOf(b.name))
  const sources = rows.flatMap((row) =>
    [row.source, ...(row.phoneSource ? [row.phoneSource] : [])].map((url) => ({
      title: row.name,
      url,
      description: row.signal,
    })),
  )
  return {
    mode: 'web' as const,
    criteria: {
      market: '',
      category: plan.rule === 'social' ? 'Company social profiles' : 'Business contacts',
      contact: {
        social: 'Any',
        both: 'Email and phone',
        either: 'Email or phone',
        email: 'Email',
        phone: 'Phone',
      }[plan.rule],
    },
    rows,
    sources,
    screened,
    warnings,
  }
}
