import Fastify from 'fastify'
import { expect, it, vi } from 'vitest'

it('isolates Hunter keys and calls email lookup only when the workspace requests one', async () => {
  vi.stubEnv('BRIEFAVANE_DB', ':memory:')
  vi.stubEnv('BRIEFAVANE_SESSION_KEY', 'test-workspace-secret')
  vi.stubEnv('BRIEFAVANE_REQUIRE_ACCOUNT', '0')
  const app = Fastify()
  try {
    const { researchEmailRoutes } = await import('./research-email.routes.js')
    const { workspaceDatabase, getWorkspace, saveWorkspace } =
      await import('../users/user.repository.js')
    const key = 'test-hunter-api-key'
    let verdict = 'valid'
    let responseStatus = 200
    let quotaFor = ''
    const provider: typeof fetch = vi.fn(async (input, init) => {
      const url = new URL(String(input))
      expect(url.host).toBe('api.hunter.io')
      expect(url.searchParams.has('api_key')).toBe(false)
      expect(new Headers(init?.headers).get('X-API-KEY')).toBe(key)
      expect(init?.redirect).toBe('error')
      if (url.pathname === '/v2/account') return Response.json({ data: {} })
      expect(url.pathname).toBe('/v2/email-finder')
      const name = url.searchParams.get('full_name')!
      expect(['Dana Cole', 'Ari Lane', 'Bea Stone', 'Pat Reed']).toContain(name)
      const [firstName, lastName] = name.split(' ')
      expect(url.searchParams.get('domain')).toBe('example.org')
      return Response.json(
        {
          data: {
            email: firstName.toLowerCase() + '.' + lastName.toLowerCase() + '@example.org',
            first_name: firstName,
            last_name: lastName,
            verification: { status: verdict },
            provenance: 'inferred',
          },
        },
        { status: name === quotaFor ? 429 : responseStatus },
      )
    })
    researchEmailRoutes(app, provider)
    const connection = '/api/research/email-connection'
    const lookup = '/api/research/work-email'
    const payload = { name: 'Dana Cole', domain: 'www.example.org', maxLookups: 1 }
    const opened = await app.inject({ method: 'GET', url: connection })
    const cookie = String(opened.headers['set-cookie']).split(';')[0]
    const headers = { cookie }
    const connected = await app.inject({
      method: 'POST',
      url: connection,
      headers,
      payload: { key },
    })
    expect(connected.json()).toEqual({ provider: 'Hunter' })
    const stored = workspaceDatabase
      .prepare('SELECT credential FROM research_email_connections')
      .get()!
    expect(Buffer.from(stored.credential as Uint8Array).includes(Buffer.from(key))).toBe(false)
    expect((await app.inject({ method: 'POST', url: lookup, payload })).statusCode).toBe(409)
    expect(
      (
        await app.inject({
          method: 'POST',
          url: lookup,
          headers,
          payload: { ...payload, maxLookups: 2 },
        })
      ).statusCode,
    ).toBe(400)
    expect(provider).toHaveBeenCalledTimes(1)

    const find = () => app.inject({ method: 'POST', url: lookup, headers, payload })
    expect((await find()).json()).toMatchObject({
      email: 'dana.cole@example.org',
      status: 'valid',
      provenance: 'inferred',
      lookups: 1,
    })
    verdict = 'accept_all'
    const unverified = (await find()).json()
    expect(unverified.status).toBe('accept_all')
    expect(unverified).not.toHaveProperty('email')
    responseStatus = 404
    expect((await find()).json().status).toBe('not_found')
    responseStatus = 429
    expect((await find()).statusCode).toBe(429)

    const { session } = await import('../users/user.services.js')
    const workspace = session(cookie).id
    const lead = {
      id: 'fixture-staff',
      name: 'Dana Cole',
      kind: 'Head of Marketing',
      market: '',
      employerDomain: 'example.org',
      address: '',
      source: 'https://example.org/staff',
      signal: 'Staff roster',
      checked: '2026-11-26',
    }
    const state = getWorkspace(workspace)
    state.liveResults = [lead, { ...lead, id: 'organization', employerDomain: undefined }]
    state.leads = [{ id: lead.id, snapshot: lead, status: 'Shortlisted', notes: 'Existing note' }]
    saveWorkspace(workspace, state)
    const fromLead = (id: string, cookieHeader = headers) =>
      app.inject({
        method: 'POST',
        url: lookup,
        headers: cookieHeader,
        payload: { leadId: id, name: 'Ignored override', domain: 'other.org', maxLookups: 1 },
      })
    expect((await fromLead(lead.id, { cookie: '' })).statusCode).toBe(404)
    expect((await fromLead('organization')).statusCode).toBe(404)
    responseStatus = 200
    verdict = 'valid'
    expect((await fromLead(lead.id)).json()).toMatchObject({
      status: 'valid',
      lead: { id: lead.id, email: 'dana.cole@example.org', workEmail: { provider: 'Hunter' } },
    })
    expect((await fromLead(lead.id)).json()).toMatchObject({ status: 'existing', lookups: 0 })
    const updated = getWorkspace(workspace)
    expect(updated.liveResults?.[0].email).toBe('dana.cole@example.org')
    expect(updated.leads[0]).toMatchObject({
      notes: 'Existing note',
      snapshot: { email: 'dana.cole@example.org' },
    })

    updated.liveResults!.push(
      { ...lead, id: 'ari', name: 'Ari Lane' },
      { ...lead, id: 'bea', name: 'Bea Stone' },
      { ...lead, id: 'pat', name: 'Pat Reed' },
    )
    saveWorkspace(workspace, updated)
    const batch = (leadIds: string[], maxLookups: number) =>
      app.inject({
        method: 'POST',
        url: lookup + '/batch',
        headers,
        payload: { leadIds, maxLookups },
      })
    expect((await batch(['ari', 'ari'], 2)).statusCode).toBe(400)
    expect((await batch(['ari', 'other-workspace-lead'], 2)).statusCode).toBe(404)
    expect(provider).toHaveBeenCalledTimes(6)
    expect((await batch([lead.id, 'ari', 'bea'], 1)).json()).toMatchObject({
      attempted: 1,
      remaining: 1,
      outcomes: [
        { id: lead.id, status: 'existing' },
        { id: 'ari', status: 'valid', lead: { email: 'ari.lane@example.org' } },
      ],
    })
    quotaFor = 'Bea Stone'
    expect((await batch(['ari', 'bea', 'pat'], 3)).json()).toMatchObject({
      attempted: 1,
      remaining: 1,
      stopped: 'Hunter usage limit reached.',
      outcomes: [
        { id: 'ari', status: 'existing' },
        { id: 'bea', status: 'unavailable' },
      ],
    })

    expect((await app.inject({ method: 'DELETE', url: connection, headers })).json()).toEqual({
      provider: null,
    })
    expect((await find()).statusCode).toBe(409)
    expect(provider).toHaveBeenCalledTimes(8)
  } finally {
    await app.close()
    vi.unstubAllEnvs()
  }
})
