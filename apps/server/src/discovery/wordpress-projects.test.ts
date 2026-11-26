import { it, expect } from 'vitest'
import { applicationsClosed, wordpressProjectBrief } from './wordpress-projects.js'
it('honors the earlier application cutoff even when the main RFP remains open', () => {
  const when = Date.parse('2026-11-26T08:00:00Z')
  expect(
    applicationsClosed(
      'Proposals are due November 30, 2026. To be considered, email by November 23, 2026 with your pricing.',
      when,
    ),
  ).toBe(true)
  expect(applicationsClosed('Apply by November 26, 2026.', when)).toBe(false)
  expect(applicationsClosed('Posted on November 5, 2026. Work starts in January.', when)).toBe(
    false,
  )
  expect(applicationsClosed('Applications are now closed.', when)).toBe(true)
  expect(wordpressProjectBrief('Find 5 recent WordPress projects with a public email')).toEqual({
    limit: 5,
    email: true,
  })
})
