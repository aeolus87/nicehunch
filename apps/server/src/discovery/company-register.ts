import { fetchApproved } from './fetch-approved.js'
import { limited } from './public-page.js'
import type { Lead } from '../leads/lead.model.js'

const industries = [
  {
    pattern: /^software (?:development|programming) (?:companies|firms)$/i,
    activity: '62.01Z',
    label: 'Software development',
  },
  { pattern: /^(?:legal|law) firms$/i, activity: '69.10Z', label: 'Legal services' },
  { pattern: /^account(?:ing|ancy) firms$/i, activity: '69.20Z', label: 'Accounting' },
  { pattern: /^advertising agencies$/i, activity: '73.11Z', label: 'Advertising agency' },
  { pattern: /^architectur(?:al|e) firms$/i, activity: '71.11Z', label: 'Architecture' },
]
export function companyBrief(prompt: string) {
  const m = prompt
    .trim()
    .match(
      /^(?:(?:find|show)(?: me)? )?(?:(\d{1,3}) )?(?:active )?(.+?) in (?:([\p{L} .’-]+),\s*)?France(?: with (?:a |an )?(?:named |registered )?(executive|company officer))?[.!?]?$/iu,
    )
  if (!m) return
  const industry = industries.find((i) => i.pattern.test(m[2]))
  if (!industry) return
  return {
    activity: industry.activity,
    label: industry.label,
    city: m[3]?.trim(),
    officer: !!m[4],
    limit: Math.max(1, Math.min(100, Number(m[1] || 20))),
  }
}
type Plan = NonNullable<ReturnType<typeof companyBrief>>
type Officer = { type_dirigeant?: string; nom?: string; prenoms?: string; qualite?: string }
type Company = {
  siren?: string
  nom_complet?: string
  etat_administratif?: string
  activite_principale?: string
  nature_juridique?: string
  dirigeants?: Officer[]
  siege?: { libelle_commune?: string; etat_administratif?: string; code_postal?: string }
}
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
async function getCompanies(url: URL, signal: AbortSignal) {
  const res = await fetchApproved(url, 2_000_000, signal)
  if (!res.ok) throw Error('Company registry unavailable')
  return JSON.parse(await limited(res, 2_000_000)) as { results: Company[]; total_pages: number }
}
async function cityPostcodes(city: string, signal: AbortSignal): Promise<string[]> {
  const url = new URL('https://geo.api.gouv.fr/communes')
  url.search = new URLSearchParams({
    nom: city,
    fields: 'nom,codesPostaux',
    limit: '20',
  }).toString()
  const res = await fetchApproved(url, 100000, signal)
  if (!res.ok) throw Error('Commune lookup unavailable')
  const matches = (
    JSON.parse(await limited(res, 100000)) as { nom: string; codesPostaux: string[] }[]
  ).filter((c) => fold(c.nom) === fold(city))
  if (matches.length !== 1) throw Error('Ambiguous commune')
  const codes = matches[0].codesPostaux.filter((c) => /^\d{5}$/.test(c))
  if (!codes.length) throw Error('No postcode')
  return codes
}
export async function searchCompanies(
  plan: Plan,
  signal: AbortSignal,
  read = getCompanies,
  locate = cityPostcodes,
) {
  const rows: Lead[] = [],
    warnings: string[] = []
  const seen = new Set<string>()
  let screened = 0
  try {
    const codes = plan.city ? await locate(plan.city, signal) : []
    for (let page = 1; page <= 4 && rows.length < plan.limit; page++) {
      const url = new URL('https://recherche-entreprises.api.gouv.fr/search')
      url.search = new URLSearchParams({
        activite_principale: plan.activity,
        etat_administratif: 'A',
        page: String(page),
        per_page: '25',
        minimal: 'true',
        include: 'siege,dirigeants',
        ...(codes.length ? { code_postal: codes.join(',') } : {}),
      }).toString()
      const data = await read(url, signal)
      if (!Array.isArray(data.results)) throw Error('Unreadable register')
      for (const c of data.results) {
        screened++
        if (
          !c.nom_complet ||
          !c.siren ||
          !/^\d{9}$/.test(c.siren) ||
          seen.has(c.siren) ||
          !c.nature_juridique?.startsWith('5') ||
          c.etat_administratif !== 'A' ||
          c.activite_principale !== plan.activity
        )
          continue
        const city = c.siege?.libelle_commune
          ?.replace(/\s+\d+(?:ER|E|EME)?(?:\s+ARRONDISSEMENT)?$/i, '')
          .trim()
        if (!city || (plan.city && fold(city) !== fold(plan.city))) continue
        const person = c.dirigeants?.find(
          (o) =>
            o.type_dirigeant === 'personne physique' &&
            o.nom &&
            o.prenoms &&
            /^(?:president(?: de sas)?|gerant|directeur general|co-gerant)$/i.test(
              fold(o.qualite ?? ''),
            ),
        )
        if (plan.officer && !person) continue
        seen.add(c.siren)
        const source = 'https://annuaire-entreprises.data.gouv.fr/entreprise/' + c.siren
        rows.push({
          id: 'fr-siren-' + c.siren,
          name: c.nom_complet,
          kind: plan.label,
          market: city + ', France',
          address: '',
          source,
          officer: person
            ? { name: person.prenoms + ' ' + person.nom, role: person.qualite! }
            : undefined,
          checked: new Date().toISOString(),
          signal: [
            plan.label + ' company listed as active in the French business register.',
            person && person.prenoms + ' ' + person.nom + ' — ' + person.qualite + '.',
          ]
            .filter(Boolean)
            .join(' '),
        })
        if (rows.length >= plan.limit) break
      }
      if (page >= data.total_pages) break
    }
  } catch {
    warnings.push('French business register unavailable or incomplete.')
  }
  if (rows.length < plan.limit)
    warnings.push('Fewer qualifying companies than requested within the registry search window.')
  return {
    mode: 'web' as const,
    criteria: {
      market: [plan.city, 'France'].filter(Boolean).join(', '),
      category: plan.label,
      contact: 'Any',
    },
    screened,
    rows,
    sources: [],
    warnings,
  }
}
