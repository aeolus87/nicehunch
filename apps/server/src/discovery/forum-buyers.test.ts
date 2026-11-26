import { expect, it } from 'vitest'
import { forumBuyerBrief, forumBuyers } from './forum-buyers.js'
it('counts distinct buyers with current requests and applies the public email rule to the original author only', async () => {
  const now = Date.parse('2026-11-26T12:00:00Z')
  const topic = {
    id: 1,
    category_id: 9,
    created_at: '2026-11-20T08:00:00Z',
    closed: false,
    archived: false,
    visible: true,
    slug: '3d-job',
    title: 'Seeking a 3D developer',
  }
  const opening = {
    post_number: 1,
    user_id: 1,
    username: 'buyer',
    post_type: 1,
    cooked: 'We are seeking a designer. Email us at hire@example.org.',
  }
  const thread = { ...topic, post_stream: { posts: [opening] } }
  const threads = [
    thread,
    {
      ...thread,
      id: 9,
      post_stream: {
        posts: [
          {
            ...opening,
            username: 'seller',
            cooked:
              "I'm a web developer. If you're still looking for a designer, contact me at seller@example.org.",
          },
        ],
      },
    },
    { ...thread, id: 2 },
    { ...thread, id: 3, title: '[For Hire] Designer' },
    { ...thread, id: 4, created_at: '2025-11-25T00:00:00Z' },
    { ...thread, id: 5, closed: true },
    {
      ...thread,
      id: 6,
      post_stream: {
        posts: [{ ...opening, username: 'unpaid', cooked: 'Seeking a developer. No upfront pay.' }],
      },
    },
    {
      ...thread,
      id: 7,
      post_stream: {
        posts: [
          { ...opening, username: 'noemail', cooked: 'Looking for a designer. Please reply.' },
          { ...opening, user_id: 22, post_number: 2 },
        ],
      },
    },
    {
      ...thread,
      id: 8,
      post_stream: {
        posts: [
          { ...opening, username: 'filled' },
          { ...opening, post_number: 2, cooked: 'The position is filled.' },
        ],
      },
    },
  ]
  const read = async (u: URL) =>
    u.pathname.startsWith('/c/')
      ? { topic_list: { topics: threads } }
      : threads.find((t) => u.pathname === '/t/' + t.id + '.json')
  const run = (brief: string) =>
    forumBuyers(forumBuyerBrief(brief)!, AbortSignal.timeout(1000), read, now)
  expect(
    (await run('Find 5 recent buyer requests on the three.js forum with a public email')).rows.map(
      (r) => [r.name, r.email],
    ),
  ).toEqual([['buyer', 'hire@example.org']])
  expect(
    (await run('Find 5 recent buyer requests on the three.js forum for a designer')).rows.map(
      (r) => r.name,
    ),
  ).toEqual(['buyer', 'noemail'])
  expect(
    forumBuyerBrief(
      'Find 5 recent buyer requests on the three.js forum with a public email and phone',
    ),
  ).toBeUndefined()
})
