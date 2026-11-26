import { benchmarkPeople } from './people-export.mjs'
import process from 'node:process'
import console from 'node:console'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, renameSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { URL, fileURLToPath } from 'node:url'

const server = new URL('../../../apps/server/', import.meta.url)
const root = fileURLToPath(server)
const require = createRequire(new URL('package.json', server))
const scratch = mkdtempSync(join(tmpdir(), 'nicehunch-benchmark-'))
const env = { ...process.env, BRIEFAVANE_DB: ':memory:', BRIEFAVANE_BRAVE_SEARCH_KEY: '' }
const features = {
  'Brief rules, directory extraction and deduplication': ['target.routes.test.ts'],
  'Contact and social identity checks': ['discovery.test.ts'],
  'Internet research and named-role lookup': ['internet.test.ts'],
  'Startup lookalikes and hiring filters': ['startup-directory.test.ts'],
  'Public hiring-post discovery': ['hacker-news.test.ts'],
  'Employer design contracts': ['design-contracts.test.ts'],
  'Cross-source freelancer briefs': ['freelance-search.test.ts'],
  'Freelance project eligibility': ['wordpress-projects.test.ts'],
  'Public forum buying requests': ['forum-buyers.test.ts'],
  'Public procurement discovery': ['nyc-tenders.test.ts'],
  'Website qualification': ['website-batch.test.ts'],
  'Scheduled discovery and retries': ['directory.test.ts', 'monday.test.ts', 'retries.test.ts'],
  'Draft approval, delivery and replies': ['outreach.test.ts'],
}
const files = Object.values(features).flat()
const outputIndex = process.argv.indexOf('--output')
const output = outputIndex < 0 ? undefined : process.argv[outputIndex + 1]
if (outputIndex >= 0 && (!output || output.startsWith('--') || !process.argv.includes('--live')))
  throw Error('Use --live --output PATH to save a coverage report')
try {
  const result = spawnSync(
    process.execPath,
    [
      join(root, 'node_modules/vitest/vitest.mjs'),
      'run',
      ...files,
      '--maxWorkers=1',
      '--testTimeout=20000',
      '--reporter=json',
      '--outputFile=' + join(scratch, 'results.json'),
    ],
    { cwd: root, env, stdio: 'inherit' },
  )
  if (result.error) throw result.error
  const report = JSON.parse(readFileSync(join(scratch, 'results.json'), 'utf8'))
  let failed = result.status !== 0
  for (const [name, paths] of Object.entries(features)) {
    const suites = paths.map((path) => report.testResults.find((s) => s.name.endsWith('/' + path)))
    const cases = suites.flatMap((s) => s?.assertionResults ?? [])
    const passed = cases.filter((c) => c.status === 'passed').length
    if (suites.some((s) => !s?.assertionResults.length) || passed !== cases.length) failed = true
    console.log(name + ': ' + passed + '/' + cases.length + ' fixture checks')
  }
  process.env.BRIEFAVANE_DB = ':memory:'
  process.env.BRIEFAVANE_BRAVE_SEARCH_KEY = ''
  if (!process.argv.includes('--live')) {
    if (failed) process.exitCode = 1
    console.log('Live 32-brief coverage probe available with --live (public network required).')
  } else {
    const { leadRoutes } = await import(new URL('dist/leads/lead.routes.js', server))
    const app = require('fastify')()
    try {
      leadRoutes(app)
      const packIndex = process.argv.indexOf('--pack')
      const pack =
        packIndex >= 0 ? JSON.parse(readFileSync(process.argv[packIndex + 1], 'utf8')) : undefined
      const prompts = pack
        ? pack.cases.map(({ id, prompt }) => ({ query_id: id, prompt }))
        : readFileSync(new URL('./input/b2b.jsonl', import.meta.url), 'utf8')
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line))
      if (
        !prompts.length ||
        (!pack && prompts.length !== 32) ||
        new Set(prompts.map((p) => p.query_id)).size !== prompts.length
      )
        throw Error('Incomplete benchmark corpus')
      const coverage = {
        pack: pack?.id ?? 'lessie-b2b-32',
        startedAt: new Date().toISOString(),
        totalCases: prompts.length,
        cases: [],
      }
      let withRows = 0,
        totalRows = 0,
        withSources = 0,
        errors = 0
      for (const { prompt, query_id } of prompts) {
        const started = Date.now()
        const response = await app.inject({
          method: 'POST',
          url: '/api/search',
          payload: { prompt },
        })
        const result = response.json()
        const rows = result.rows
        coverage.cases.push({
          id: query_id,
          ...(!pack &&
            Array.isArray(rows) && {
              people: benchmarkPeople(rows),
              candidates: rows.map(({ id, name, kind, source, signal }) => ({
                id,
                name,
                kind,
                source,
                signal,
              })),
              warnings: result.warnings,
            }),
          httpStatus: response.statusCode,
          elapsedMs: Date.now() - started,
          ...(pack && {
            mode: result.mode,
            ...(result.requested !== undefined && { requested: result.requested }),
            sourceLinks: (result.sources ?? []).map(({ title, url }) => ({ title, url })),
            warnings: result.warnings,
            ...(result.emailCandidates && {
              emailCandidates: result.emailCandidates.map(
                ({ name, kind, source, employerDomain }) => ({
                  name,
                  kind,
                  source,
                  employerDomain,
                }),
              ),
            }),
            ...(result.employerChecks && { employerChecks: result.employerChecks }),
            ...(result.profileChecks && { profileChecks: result.profileChecks }),
            ...(result.websiteChecks && { websiteChecks: result.websiteChecks }),
            candidates: (rows ?? []).map((r) => ({
              name: r.name,
              market: r.market,
              source: r.source,
              ...(pack.cases.find((c) => c.id === query_id)?.feature === 'first-party contact' && {
                directory: r.directory,
                evidence: r.signal,
                mailDomain: r.mailDomain,
                ...(r.socials?.length && { socials: r.socials }),
              }),
              ...(r.socials?.some((p) => p.platform === 'Bluesky') && {
                profileDescription: r.signal,
                socials: r.socials,
              }),
              ...(result.profileChecks && { socials: r.socials, directory: r.directory }),
              ...(r.forumRequest && { forumRequest: r.forumRequest }),
              ...(r.tender && { tender: r.tender }),
              ...(r.vacancy && { vacancy: r.vacancy }),
              hasEmail: !!r.email,
              hasPhone: !!r.phone,
            })),
          }),
          sources: result.sources?.length ?? 0,
          returnedRows: Array.isArray(rows) ? rows.length : null,
        })
        if (output) {
          writeFileSync(output + '.tmp', JSON.stringify(coverage, null, 2) + '\n')
          renameSync(output + '.tmp', output)
        }
        if (result.sources?.length) withSources++
        if (response.statusCode !== 200 || !Array.isArray(rows)) {
          errors++
          console.error(query_id, response.statusCode)
          continue
        }
        totalRows += rows.length
        if (rows.length) {
          withRows++
          console.log(query_id, rows.length, 'rows requiring independent review')
        }
      }
      console.log(
        'Search API coverage: ' +
          withRows +
          '/' +
          prompts.length +
          ' prompts returned rows; ' +
          totalRows +
          ' rows; ' +
          withSources +
          ' prompts returned discovery sources; ' +
          errors +
          ' errors.',
      )
      if (failed || errors) process.exitCode = 1
    } finally {
      await app.close()
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
