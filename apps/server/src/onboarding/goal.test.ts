import { it, expect } from 'vitest'
import { interpretGoal, localGoal, validGoal } from './goal.services.js'
import { blankGoal, goalSearch } from '@briefavane/core'
it('leaves vague funding open and preserves the original brief', async () => {
  const brief = 'We need funding in Cebu'
  const res = await interpretGoal(brief, '')
  expect(res.goal).toMatchObject({ brief, kind: '', market: 'Cebu' })
  expect(goalSearch(res.goal)).toBeNull()
})
it('accepts validated provider output and recovers from quota or malformed responses', async () => {
  const brief = 'Find clinics',
    fields = {
      ...blankGoal,
      market: 'Sydney',
      target: 'Dentists',
      contact: 'Email',
      kind: 'Clients',
    }
  const success = await interpretGoal(brief, 'test', async () =>
    Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(fields) }] } }] }),
  )
  expect(success.parser).toBe('gemini')
  expect(goalSearch(success.goal)?.mode).toBe('live')
  for (const response of [new Response(null, { status: 429 }), Response.json({ candidates: [] })]) {
    expect((await interpretGoal(brief, 'test', async () => response)).parser).toBe('local')
  }
  expect(validGoal({ ...fields, market: [] })).toBe(false)
})
it('keeps unavailable goals and additional requirements out of search', () => {
  expect(goalSearch(localGoal('dentists in Sydney with email hiring now'))).toBeNull()
  expect(
    goalSearch({
      ...blankGoal,
      kind: 'Sponsors',
      target: 'Dentists',
      market: 'Sydney',
      contact: 'Email',
    }),
  ).toBeNull()
})
