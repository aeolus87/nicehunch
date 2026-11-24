import assert from 'node:assert/strict'

const base = process.env.BRIEFAVANE_TEST_URL ?? 'http://127.0.0.1:4173'
const headers = { 'content-type': 'application/json', 'x-briefavane': '1' }
const response = await fetch(base + '/api/search', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    mode: 'live',
    prompt: 'Find 20 dental clinics in Sydney with a public email',
  }),
  signal: AbortSignal.timeout(125000),
})
const result = await response.json()
assert.equal(response.status, 200, result.message)
assert.equal(result.mode, 'live')
console.table(
  result.rows.map(({ name, email, source, checked }) => ({ name, email, source, checked })),
)
console.log({
  scope: result.scope,
  screened: result.screened,
  attempted: result.attempted,
  unavailable: result.unavailable,
  cached: result.cached,
})
assert.ok(result.rows.length > 0, 'No published clinic-domain email was found on this run.')
for (const row of result.rows) {
  assert.ok(row.directory.startsWith('https://www.openstreetmap.org/'))
  assert.equal(new URL(row.source).hostname.replace(/^www\./, ''), row.email.split('@')[1])
  assert.ok(Number.isFinite(Date.parse(row.checked)))
}
