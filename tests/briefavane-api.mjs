import assert from 'node:assert/strict'
const base = process.env.BRIEFAVANE_TEST_URL ?? 'http://127.0.0.1:4173'
const json = { 'Content-Type': 'application/json', 'X-Briefavane': '1' }
const initial = await fetch(base + '/api/workspace')
const cookie = initial.headers.get('set-cookie').split(';')[0]
assert.match(initial.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/)
const request = async (path, method = 'GET', body) =>
  fetch(base + path, { method, headers: { ...json, cookie }, body: body && JSON.stringify(body) })
const result = await (
  await request('/api/search', 'POST', { prompt: 'Cafés in Manchester' })
).json()
assert.ok(result.rows.length >= 5)
const id = result.rows[0].id
await request('/api/leads', 'POST', { ids: [id, id] })
await request('/api/leads', 'POST', { ids: [id] })
assert.equal((await (await request('/api/leads')).json()).length, 1)
assert.equal((await (await fetch(base + '/api/leads')).json()).length, 0)
assert.equal(
  (
    await fetch(base + '/api/leads', {
      method: 'POST',
      headers: { ...json, cookie, 'sec-fetch-site': 'cross-site' },
      body: JSON.stringify({ ids: [id] }),
    })
  ).status,
  403,
)
const watch = await (
  await request('/api/watchlists', 'POST', { prompt: 'Cafés in Manchester' })
).json()
assert.ok(watch.newCount > 0)
assert.equal(
  (await (await request('/api/watchlists', 'POST', { watchId: watch.id })).json()).newCount,
  0,
)
const { token } = await (await request('/api/connections', 'POST', { client: 'Codex' })).json()
const call = (method, params) =>
  fetch(base + '/mcp', {
    method: 'POST',
    headers: { ...json, authorization: 'Bearer ' + token },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
assert.equal(
  (await (await call('initialize', { protocolVersion: '2025-11-25' })).json()).result
    .protocolVersion,
  '2025-11-25',
)
assert.equal((await (await call('tools/list')).json()).result.tools[0].name, 'read_saved_leads')
const list = await (await call('tools/call', { name: 'read_saved_leads' })).json()
assert.equal(list.result.structuredContent.leads[0].id, id)
await request('/api/connections/Codex', 'DELETE', {})
assert.equal((await call('tools/list')).status, 401)
console.log(
  'Catalog search, idempotent saves, session isolation, cross-site rejection, watchlist refresh, and MCP key revocation passed.',
)
