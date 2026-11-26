import { appSupportContact } from './app-support.js'
import { requestedContact } from '@briefavane/core'
import { businessContact, type ChannelRule } from './business-contact.js'
import { latestFundingRound } from './company-funding.js'
import { attributedEmail } from './contact.js'
import { indexedStaffMailbox, publishedStaffMailbox } from './product-contacts.js'
import { canadianFintech } from './canadian-fintech.js'
import { searchStartups, startupBrief } from './startup-directory.js'
import { searchStaff, staffBrief } from './staff-directory.js'
import type { Lead } from '../leads/lead.model.js'

type Employer = Pick<Lead, 'name' | 'market' | 'kind' | 'source' | 'businessWebsite' | 'funding'>

type SectorStaffPlan = {
  role: string
  sector: string
  location: string
  limit?: number
  size?: { min: number; max: number }
  funding?: string
  businessChannel?: ChannelRule
  requireEmail?: boolean
  requirePhone?: boolean
  cohort?: NonNullable<ReturnType<typeof startupBrief>>
  startupsOnly?: boolean
  additionalEmployers?: (signal: AbortSignal) => Promise<Employer[]>
}
export function sectorStaffBrief(prompt: string): SectorStaffPlan | undefined {
  const brief = prompt.trim().replace(/[.!?]$/, '')
  const stages =
    /^(.+?)(?:,?\s+then\s+|[.]\s+)(?:find|identify|show) (?:the |a |an )?([^.,!?]+?) (?:at|for) each (?:company|employer|startup)( with .+)?$/i.exec(
      brief,
    )
  if (stages) {
    const cohort = startupBrief(stages[1])
    const channelClause =
      / (?:and|with) (?:a |an |the )?(?:public |published )?(?:company|business) (?:email|phone)(?: (?:or|and) (?:email|phone))?$/i
    const before = channelClause.exec(stages[2])
    const after = stages[3] && channelClause.exec(stages[3])
    if ((before && stages[3]) || (after && after.index !== 0)) return
    const channel = before || after
    const businessChannel = channel ? requestedContact(channel[0]) : undefined
    const role = before ? stages[2].slice(0, before.index) : stages[2]
    const person = staffBrief(
      'Find the ' + role + ' at company.example' + (after ? '' : stages[3] || ''),
    )
    if (
      !cohort ||
      !person ||
      /\b(?:who|with|without|that|whose|verify|verified|and then)\b/i.test(person.role)
    )
      return
    return {
      ...(businessChannel && { businessChannel }),
      role: person.role.toLowerCase(),
      sector: cohort.sector || '',
      location: cohort.location || '',
      cohort,
      startupsOnly: true,
      ...(person.requireEmail && { requireEmail: true }),
      ...(person.requirePhone && { requirePhone: true }),
    }
  }
  const email =
    / with (?:an? |their )?(?:(?:published|public|work|business) )*emails?(?: address(?:es)?)?$/i.exec(
      brief,
    )
  const scoped =
    /^(?:list|find|show)(?: me)? (?:(\d{1,2}) )?(heads? of marketing|vps? of marketing|heads? of growth|marketing directors?|sales directors?|product managers?|software engineers?) (?:at|from) (.+)$/i.exec(
      email ? brief.slice(0, email.index) : brief,
    )
  if (!scoped) return
  const limit = scoped[1] === undefined ? undefined : Number(scoped[1])
  if (limit !== undefined && (limit < 1 || limit > 50)) return
  const employers = scoped[3]
  const explicitYc = /^(?:YC|Y Combinator) /i.test(employers)
  const employer = startupBrief('Find ' + (explicitYc ? '' : 'YC ') + employers)
  if (
    !employer?.sector ||
    !employer.location ||
    employer.hiring ||
    employer.contact ||
    /\b(?:who|near|from|only|including|or)\b/i.test(employer.location)
  )
    return
  return {
    ...(email && { requireEmail: true }),
    ...(limit !== undefined && { limit }),
    role: scoped[2]
      .toLowerCase()
      .replace(/^(head|vp)s of /, '$1 of ')
      .replace(/s$/, ''),
    ...(employer.funding && { funding: employer.funding }),
    sector: employer.sector,
    location: employer.location,
    ...(employer.size && { size: employer.size }),
    ...((explicitYc || / startups in /i.test(prompt)) && { startupsOnly: true }),
  }
}

export async function sectorStaff(
  plan: NonNullable<ReturnType<typeof sectorStaffBrief>>,
  signal: AbortSignal,
  search?: Parameters<typeof appSupportContact>[4],
  discover = searchStartups,
  staff = searchStaff,
  fintechDirectory = canadianFintech,
  mailbox = publishedStaffMailbox,
  fundingLookup = latestFundingRound,
  businessLookup = businessContact,
) {
  const start = Date.now()
  const queue: Employer[] = []
  const providerQueue: Employer[] = []
  let preferProvider = true
  const hosts = new Set<string>()
  const rows: Lead[] = []
  const full = () => plan.limit !== undefined && rows.length >= plan.limit
  const warnings: string[] = []
  const directories = new Set<Promise<void>>()
  const named = new Set<string>()
  let mailboxChecks = 0,
    mailboxErrors = 0
  let businessChecks = 0,
    businessErrors = 0
  const businessOutcomes: { company: string; outcome: string }[] = []
  const fundingChecks: {
    company: string
    round?: string
    source?: string
    outcome: 'matched' | 'excluded' | 'unknown'
  }[] = []
  let firstMatchMs: number | null = null
  let additionalCandidates = 0
  function enqueue(companies: Employer[], fromProvider: boolean) {
    for (const company of companies) {
      if (!company.businessWebsite) continue
      const host = new URL(company.businessWebsite).hostname.replace(/^www\./, '')
      if (hosts.has(host)) {
        if (fromProvider) {
          const waiting = queue.findIndex(
            (item) => new URL(item.businessWebsite!).hostname.replace(/^www\./, '') === host,
          )
          if (waiting !== -1) providerQueue.push(...queue.splice(waiting, 1))
        }
        continue
      }
      hosts.add(host)
      const destination = fromProvider ? providerQueue : queue
      destination.push(company)
    }
  }
  function load(request: Promise<Employer[]>, warning: string, fromProvider = false) {
    const task = request
      .then((companies) => enqueue(companies, fromProvider))
      .catch(() => {
        warnings.push(warning)
      })
      .finally(() => {
        directories.delete(task)
      })
    directories.add(task)
  }
  load(
    discover(
      plan.cohort ?? {
        sector: plan.sector,
        location: plan.location,
        ...(plan.size && { size: plan.size }),
        limit: 30,
        hiring: false,
      },
    ).then((yc) => {
      warnings.push(...yc.warnings)
      return yc.rows
    }),
    'Startup directory unavailable.',
  )
  if (!plan.startupsOnly && !plan.size && /^fintech$/i.test(plan.sector))
    load(
      fintechDirectory(plan.location, AbortSignal.any([signal, AbortSignal.timeout(10000)])),
      'Canadian fintech directory unavailable.',
    )
  if (plan.additionalEmployers)
    load(
      plan
        .additionalEmployers(AbortSignal.any([signal, AbortSignal.timeout(9000)]))
        .then((companies) => {
          additionalCandidates = companies.length
          return companies
        }),
      'Hunter company discovery unavailable. Public employer sources were still checked.',
      true,
    )
  const sources: { title: string; url: string; description: string }[] = []
  let checked = 0,
    readable = 0
  const role = ['product manager', 'software engineer'].includes(plan.role)
    ? ['', 'senior ', 'sr. ', 'lead ', 'staff ', 'principal ', 'associate ']
        .map((prefix) => prefix + plan.role)
        .join(' or ')
    : plan.role
  const mailboxQueue: Lead[] = []
  const unresolved = new Map<string, Lead>()
  const activeMailboxes = new Set<Promise<void>>()
  const orderedPeople = new Map<string, number>()
  function collectPerson(person: Lead) {
    if (full()) return
    firstMatchMs ??= Date.now() - start
    rows.push(person)
  }
  function startMailboxes() {
    while (!signal.aborted && !full() && activeMailboxes.size < 2 && mailboxQueue.length) {
      const person = mailboxQueue.shift()!
      const address = person.businessWebsite!
      const host = new URL(address).hostname.replace(/^www\./, '')
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(7000)])
      const attempts = [
        mailbox(person.name, address, AbortSignal.any([deadline, AbortSignal.timeout(5000)])),
        ...(search ? [indexedStaffMailbox(person.name, host, deadline, search)] : []),
      ]
      mailboxChecks++
      const task = Promise.allSettled(attempts)
        .then((results) => {
          if (results[0].status === 'rejected') mailboxErrors++
          const proofs = results.flatMap((result) =>
            result.status === 'fulfilled' && result.value ? [result.value] : [],
          )
          const [proof] = proofs
          if (proof && proofs.every((p) => p.email.toLowerCase() === proof.email.toLowerCase()))
            collectPerson({ ...person, email: proof.email, directory: proof.source })
        })
        .finally(() => {
          activeMailboxes.delete(task)
          startMailboxes()
        })
      activeMailboxes.add(task)
    }
  }
  async function worker() {
    while (!signal.aborted && !full()) {
      const company = preferProvider
        ? (providerQueue.shift() ?? queue.shift())
        : (queue.shift() ?? providerQueue.shift())
      preferProvider = !preferProvider
      if (!company) {
        if (!directories.size) return
        await Promise.race(directories)
        continue
      }
      if (!company.businessWebsite) continue
      let funding = company.funding
      if (plan.funding) {
        const evidence = await fundingLookup(
          company.name,
          company.businessWebsite,
          AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        ).catch(() => undefined)
        const outcome = !evidence
          ? 'unknown'
          : evidence.round.toLowerCase() === plan.funding.toLowerCase()
            ? 'matched'
            : 'excluded'
        fundingChecks.push({ company: company.name, ...evidence, outcome })
        if (outcome !== 'matched') continue
        funding = evidence
      }
      checked++
      sources.push({
        title: company.name,
        url: company.source,
        description: company.kind + ' · ' + company.market,
      })
      const address = new URL(company.businessWebsite).origin
      const people = await staff(
        {
          role,
          address,
          ...(plan.requirePhone && { requirePhone: true }),
          ...(plan.requireEmail && { enrichMissingEmail: true }),
          ...((plan.requireEmail || plan.limit !== undefined) &&
            !plan.requirePhone && { parallelChart: true }),
        },
        AbortSignal.any([signal, AbortSignal.timeout(9500)]),
      ).catch(() => undefined)
      if (full() || !people) continue
      if (people.screened || people.rows.length) readable++
      if (plan.businessChannel) {
        const officer = people.rows[0]
        if (!officer) continue
        named.add(officer.id)
        businessChecks++
        let outcome = 'No qualifying company contact on the pages checked.'
        let unreadable = false
        let published = await businessLookup(
          address,
          plan.businessChannel,
          AbortSignal.any([signal, AbortSignal.timeout(16000)]),
        ).catch((error: unknown) => {
          const message = error instanceof Error ? error.message : ''
          outcome = /Robots exclusion/i.test(message)
            ? 'Publisher excluded a page from crawling.'
            : /Response too large|Maximum file size exceeded/i.test(message)
              ? 'Publisher page exceeded the reader size limit.'
              : /aborted|timeout|timed out/i.test(message)
                ? 'Company contact lookup timed out.'
                : 'Company contact source unavailable.'
          unreadable = true
          return undefined
        })
        let appGuide: string | undefined
        if (!published && search && !signal.aborted) {
          const app = await appSupportContact(
            company.name,
            address,
            plan.businessChannel,
            AbortSignal.any([signal, AbortSignal.timeout(12000)]),
            search,
          ).catch(() => undefined)
          if (app) {
            published = { email: app.email, phone: app.phone, source: app.source }
            appGuide = app.guide
            sources.push({
              title: company.name + ' app download',
              url: app.guide,
              description: 'Employer link to the official app listing.',
            })
          }
        }
        businessOutcomes.push({
          company: company.name,
          outcome: published ? 'Published company contact found.' : outcome,
        })
        if (!published) {
          if (unreadable) businessErrors++
          continue
        }
        firstMatchMs ??= Date.now() - start
        rows.push({
          ...published,
          id: 'business-domain-' + new URL(address).hostname.replace(/^www\./, ''),
          name: company.name,
          kind: company.kind,
          market: company.market,
          address: '',
          checked: new Date().toISOString(),
          businessWebsite: address,
          officer: { name: officer.name, role: officer.kind, source: officer.source },
          directory: company.source,
          ...(funding && { funding }),
          signal:
            (appGuide ? 'App support contact published by ' : 'Business contact published by ') +
            company.name +
            '. ' +
            officer.name +
            ' is listed as ' +
            officer.kind +
            '.',
        })
        continue
      }
      for (const person of people.rows) {
        if (full()) break
        if ((plan.requirePhone && !person.phone) || named.has(person.id)) continue
        named.add(person.id)
        const candidate = {
          ...person,
          ...(funding && { funding }),
          organizationSource: company.source,
          employerDomain: new URL(address).hostname.replace(/^www\./, ''),
          businessWebsite: address,
          signal: person.signal + ' Listed company location: ' + company.market + '.',
        }
        const host = candidate.employerDomain
        if (plan.requireEmail) orderedPeople.set(person.id, orderedPeople.size)
        if (
          plan.requireEmail &&
          (!person.email ||
            person.email.toLowerCase().split('@')[1] !== host ||
            !attributedEmail(person.name, person.email))
        ) {
          const pending = { ...candidate, email: undefined, workEmail: undefined }
          unresolved.set(pending.id, pending)
          mailboxQueue.push(pending)
          startMailboxes()
        } else collectPerson(candidate)
      }
    }
  }
  await Promise.all(Array.from({ length: 3 }, worker))
  while (activeMailboxes.size) await Promise.race(activeMailboxes)
  if (plan.requireEmail) rows.sort((a, b) => orderedPeople.get(a.id)! - orderedPeople.get(b.id)!)
  if (mailboxQueue.length && !full())
    warnings.push(
      mailboxQueue.length + ' named people remained when the mailbox deadline was reached.',
    )
  const remaining = queue.length + providerQueue.length
  if (remaining && signal.aborted && !full())
    warnings.push(remaining + ' employers remained when the search deadline was reached.')
  if (plan.funding && !checked)
    warnings.push('No employer had a published latest round matching ' + plan.funding + '.')
  else if (!named.size) warnings.push('No matching named staff found among the employers checked.')
  else if (!rows.length && plan.businessChannel)
    warnings.push(
      'Located the requested role. No company contact matching the brief was recovered.',
    )
  else if (!rows.length && plan.requireEmail)
    warnings.push('No published individual work email recovered for the matching staff.')
  if (plan.limit !== undefined && !full())
    warnings.push('Found ' + rows.length + ' of ' + plan.limit + ' requested contacts.')
  const qualified = new Set(rows.map((row) => row.id))
  const emailCandidates = !full()
    ? [...unresolved.values()].filter((row) => !qualified.has(row.id)).slice(0, 20)
    : []
  return {
    mode: 'web' as const,
    ...(emailCandidates.length && { emailCandidates }),
    ...(plan.limit !== undefined && { requested: plan.limit }),
    criteria: {
      market: plan.location,
      category: plan.role,
      contact: plan.businessChannel
        ? {
            email: 'Company email',
            phone: 'Company phone',
            either: 'Company email or phone',
            both: 'Company email and phone',
          }[plan.businessChannel]
        : plan.requireEmail
          ? 'Email'
          : plan.requirePhone
            ? 'Phone'
            : 'Any',
    },
    screened: checked,
    rows,
    sources,
    warnings,
    ...(plan.funding && { fundingChecks }),
    employerChecks: {
      discovered: hosts.size,
      ...(plan.additionalEmployers && { additionalCandidates }),
      checked,
      readable,
      named: named.size,
      ...(plan.requireEmail && { mailboxChecks, mailboxErrors, withWorkEmail: rows.length }),
      ...(plan.businessChannel && {
        businessChecks,
        businessErrors,
        withCompanyContact: rows.length,
        businessOutcomes,
      }),
      firstMatchMs,
    },
  }
}
