import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL, URL } from 'node:url'
import process from 'node:process'

// Only routes that emit named people can contribute to the people benchmark.
export function benchmarkPeople(rows) {
  return rows.flatMap((r) => {
    const officer = r.officer
    if (
      !officer &&
      !(r.id.startsWith('web-') && r.organizationSource) &&
      !/^(staff|yc-founder|chart|research-chart|profile|role|wikidata)-/.test(r.id)
    )
      return []
    const name = officer?.name || r.name
    if (!name?.trim() || !r.source) return []
    const profile = r.professionalProfile?.url || r.source
    return [
      {
        name,
        headline: officer ? officer.role + ' at ' + r.name : r.kind,
        match_reason: r.signal,
        source: r.source,
        ...(r.professionalProfile && {
          employer_domain: r.professionalProfile.employerDomain,
          profile_source: r.professionalProfile.source || r.source,
          profile,
        }),
        ...(/^https:\/\/(?:[a-z]+\.)?linkedin\.com\/in\//i.test(profile) && {
          profile_links: [{ value: 'linkedin', url: profile }],
        }),
        ...(/^(?:staff|role)-/.test(r.id) && !officer && r.email && { email: r.email }),
      },
    ]
  })
}

export function peopleCsv(report, prompts) {
  const cases = new Map(report.cases.map((c) => [c.id, c]))
  if (
    cases.size !== prompts.length ||
    report.cases.length !== prompts.length ||
    report.totalCases !== prompts.length ||
    new Set(prompts.map((p) => p.query_id)).size !== prompts.length
  )
    throw Error('Incomplete or duplicate cases')
  const lines = ['query_id,prompt,results_json']
  for (const { query_id, prompt } of prompts) {
    const c = cases.get(query_id)
    if (c?.httpStatus !== 200 || !Number.isInteger(c.returnedRows) || c.returnedRows < 0)
      throw Error('Missing or failed search: ' + query_id)
    const people = c.people ?? (c.returnedRows === 0 ? [] : undefined)
    if (!Array.isArray(people) || people.length > c.returnedRows)
      throw Error('Missing or inconsistent person evidence: ' + query_id)
    lines.push(
      [query_id, prompt, JSON.stringify(people)]
        .map((s) => '"' + s.replaceAll('"', '""') + '"')
        .join(','),
    )
  }
  return lines.join('\n') + '\n'
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , report, output] = process.argv
  if (!report || !output) throw Error('Usage: node people-export.mjs REPORT OUTPUT.csv')
  const prompts = readFileSync(new URL('./input/b2b.jsonl', import.meta.url), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  writeFileSync(output, peopleCsv(JSON.parse(readFileSync(report, 'utf8')), prompts))
}
