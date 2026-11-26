import { expect, it, vi } from 'vitest'
it('queues fresh qualified leads once, using the workspace template, across concurrent ticks and later runs', async () => {
  vi.stubEnv('BRIEFAVANE_DB', ':memory:')
  try {
    const {
      workspaceDatabase: db,
      saveWorkspace,
      getWorkspace,
    } = await import('../users/user.repository.js')
    const { nextMonday, configure, runNow, runDue, reviewState } = await import('./monday.js')
    expect(nextMonday(new Date('2026-11-24T00:00Z'))).toBe('2026-11-29T22:00:00.000Z')
    expect(nextMonday(new Date('2026-06-23T00:00Z'))).toBe('2026-06-28T23:00:00.000Z')
    const id = 'fixture',
      now = new Date('2026-11-29T22:01Z')
    saveWorkspace(id, {
      templates: [{ id: 't', name: 'Intro', subject: 'Hello {{business}}', body: 'In {{market}}' }],
      leads: [],
      watchlists: [],
      searches: [],
    })
    configure(id, 't', true)
    const due = () =>
      db.prepare("UPDATE monday_watch SET due='2026-11-29T22:00:00Z' WHERE workspace=?").run(id)
    due()
    const clinic = {
      id: 'a',
      name: 'Clinic A',
      kind: 'Dental clinic',
      signal: 'fixture',
      market: 'Sydney',
      checked: now.toISOString(),
      address: '',
      source: 'https://example.org',
      websitePresence: 'No standalone site found',
      phone: '02 1234 5678',
      email: 'a@example.org',
    }
    const discover = vi.fn(async () => ({
      rows: [
        clinic,
        { ...clinic, id: 'same-inbox' },
        {
          ...clinic,
          id: 'site',
          websitePresence: 'Listed website',
          email: 'site@example.org',
          phone: '02 9999 0000',
        },
        { ...clinic, id: 'no-phone', phone: '' },
      ],
      scope: 'Ryde',
      reviews: [],
      ids: [],
      checked: now.toISOString(),
      cursor: 4,
      failed: [],
    }))
    await Promise.all([runDue(now, discover), runDue(now, discover)])
    expect(discover).toHaveBeenCalledTimes(1)
    expect(getWorkspace(id).leads).toHaveLength(1)
    expect(reviewState(id).drafts).toMatchObject([
      { subject: 'Hello Clinic A', body: 'In Sydney', reviewed: false },
    ])
    due()
    await runDue(now, discover)
    expect(reviewState(id).drafts).toHaveLength(1)
    const next = reviewState(id).schedule?.nextRun
    const manual = runNow(id, now, discover)
    await expect(runNow(id, now, discover)).rejects.toThrow('current run')
    await manual
    expect(reviewState(id).schedule?.nextRun).toBe(next)
    expect(reviewState(id).drafts).toHaveLength(1)
    configure(id, 't', false)
    due()
    await runDue(now, discover)
    expect(discover).toHaveBeenCalledTimes(3)
  } finally {
    vi.unstubAllEnvs()
  }
})
