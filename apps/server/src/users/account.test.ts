import { it, expect, vi } from 'vitest'
import Fastify from 'fastify'
it('claims the original workspace, signs in on another device and revokes sessions on recovery', async () => {
  vi.stubEnv('BRIEFAVANE_DB', ':memory:')
  const app = Fastify()
  try {
    const { accountRoutes } = await import('./account.js')
    const { workspaceId } = await import('./user.controller.js')
    accountRoutes(app)
    app.get('/scope', (req, reply) => ({ id: workspaceId(req, reply) }))
    const scope = async (cookie = '') => app.inject({ url: '/scope', headers: { cookie } })
    const first = await scope(),
      guest = first.cookies[0],
      id = first.json().id
    const account = { name: 'launch-user', password: 'long fixture phrase' }
    const post = (action: string, data: object, cookie = '') =>
      app.inject({ method: 'POST', url: '/api/auth/' + action, payload: data, headers: { cookie } })
    const original = guest.name + '=' + guest.value
    const register = await post('register', account, original)
    expect(register.statusCode).toBe(200)
    expect((await scope(original)).statusCode).toBe(401)
    const cookie = (res: typeof register) =>
      'bv_session=' + res.cookies.find((c) => c.name === 'bv_session')!.value
    const second = await post('login', account)
    expect((await scope(cookie(second))).json().id).toBe(id)
    const stranger = await post('register', { ...account, name: 'different-user' })
    expect((await scope(cookie(stranger))).json().id).not.toBe(id)
    const recovery = register.json().recovery
    const reset = await post('recover', { ...account, recovery, password: 'replacement password' })
    expect(reset.json().recovery).not.toBe(recovery)
    expect((await scope(cookie(reset))).json().id).toBe(id)
    vi.stubEnv('BRIEFAVANE_REQUIRE_ACCOUNT', '1')
    expect((await scope(cookie(second))).statusCode).toBe(401)
    expect((await post('recover', { ...account, recovery })).statusCode).toBe(400)
    expect((await post('login', account)).statusCode).toBe(401)
  } finally {
    vi.unstubAllEnvs()
    await app.close()
  }
})
