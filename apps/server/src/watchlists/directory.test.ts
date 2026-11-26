import type { Element } from '../discovery/directory.js'
import { expect, it, vi } from 'vitest'

it('uses the configured geography and trade, requires both contacts, and saves each match once', async () => {
  vi.stubEnv('BRIEFAVANE_DB', ':memory:')
  try {
    const { runDirectory } = await import('./directory.js')
    const { workspaceDatabase: db, getWorkspace } = await import('../users/user.repository.js')
    const brief = {
      target: 'Plumbers',
      market: 'Melbourne',
      contact: 'Email and phone',
      weekly: true,
    }
    db.prepare(
      "INSERT INTO directory_watch(id,workspace,brief,due,result) VALUES('w','test',?,'2000-01-01','')",
    ).run(JSON.stringify(brief))
    const read = vi.fn(async (url: URL): Promise<Element[]> => {
      const query = url.searchParams.get('data')
      expect(query).toContain('["craft"="plumber"]')
      expect(query).toContain('-37.8136,144.9631')
      return [
        {
          type: 'node',
          id: 1,
          tags: { name: 'Plumber A', email: 'a@example.org', phone: '03 1234 1234' },
        },
        { type: 'node', id: 2, tags: { name: 'Plumber B', email: 'b@example.org' } },
        {
          type: 'node',
          id: 3,
          tags: { name: 'Duplicate', phone: '03 1234 1234', email: 'c@example.org' },
        },
      ]
    })
    await runDirectory('test', 'w', true, read)
    await runDirectory('test', 'w', false, read)
    expect(getWorkspace('test').leads.map((l) => l.snapshot?.name)).toEqual(['Plumber A'])
    expect(db.prepare("SELECT due,result FROM directory_watch WHERE id='w'").get()).toMatchObject({
      due: expect.stringMatching(/^20(?!00)/),
      result: expect.stringContaining('0 new leads saved'),
    })
  } finally {
    vi.unstubAllEnvs()
  }
})
