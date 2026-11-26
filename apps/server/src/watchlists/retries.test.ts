import { expect, it, vi } from 'vitest'
it('retries unresolved records separately, once per lease, without moving the discovery cursor or Monday date', async () => {
  vi.stubEnv('BRIEFAVANE_DB', ':memory:')
  try {
    const { saveWorkspace, getWorkspace } = await import('../users/user.repository.js')
    const { configure, runNow, runDue, reviewState } = await import('./monday.js')
    const workspace = 'retry-fixture',
      start = new Date()
    saveWorkspace(workspace, {
      templates: [{ id: 't', name: 'Hello', subject: 'Hi', body: 'Hello' }],
      leads: [],
      watchlists: [],
      searches: [],
    })
    configure(workspace, 't', true)
    const due = reviewState(workspace).schedule!.nextRun
    const now = new Date(+new Date(due) - 3 * 86400000)
    const review = {
      id: 'live-osm-node-42',
      name: 'Example Clinic',
      source: 'https://www.openstreetmap.org/node/42',
      suburb: 'Ryde',
      presence: 'Missing public email',
    }
    const base = {
      checked: start.toISOString(),
      scope: 'Ryde',
      reviews: [review],
      ids: [review.id],
      rows: [],
      cursor: 4,
      failed: [],
    }
    await runNow(workspace, now, async () => base)
    expect(reviewState(workspace).schedule?.retryQueue?.pending).toBe(1)
    const retry = vi.fn(async () => base)
    const later = new Date(+now + 3600000)
    const manualRetry = runNow(workspace, now, retry, true)
    await expect(runNow(workspace, now, retry, true)).rejects.toThrow('current run')
    await manualRetry
    expect(retry).toHaveBeenCalledTimes(1)
    expect(retry.mock.calls[0]).toEqual([
      4,
      new Set(),
      [{ id: review.id, name: review.name, suburb: review.suburb }],
    ])
    expect(reviewState(workspace).schedule?.retryReport?.reviews).toHaveLength(1)
    await runDue(new Date(+later + 86400000), retry)
    expect(reviewState(workspace).schedule?.retryQueue).toMatchObject({ exhausted: 1, pending: 0 })
    expect(reviewState(workspace).schedule?.nextRun).toBe(due)
    expect(getWorkspace(workspace).websiteBatch?.cursor).toBe(4)
    expect(reviewState(workspace).drafts).toHaveLength(0)
    await expect(runNow(workspace, later, retry, true)).rejects.toThrow('No pending')
    await runNow(workspace, later, async () => base)
  } finally {
    vi.unstubAllEnvs()
  }
})
