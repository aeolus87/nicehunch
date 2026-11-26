import type { FastifyInstance } from 'fastify'
import { inventory } from './search.services.js'

import { workspaceId } from '../users/user.controller.js'
import { getWorkspace } from '../users/user.repository.js'
type Filter = 'all' | 'email' | 'phone' | 'both'
type View = 'evidence' | 'compare'
function rules(prompt: string): { filter: Filter; view: View } | null {
  if (!/email|phone|evidence|sources?|compare|contact|match|lead|business/i.test(prompt))
    return null
  return {
    filter:
      /email/i.test(prompt) && /phone/i.test(prompt) && !/\bor\b/i.test(prompt)
        ? 'both'
        : /email/i.test(prompt)
          ? 'email'
          : /phone/i.test(prompt)
            ? 'phone'
            : 'all',
    view: /compare/i.test(prompt) ? 'compare' : 'evidence',
  }
}

async function interpret(prompt: string) {
  if (!process.env.BRIEFAVANE_AI_KEY || !process.env.BRIEFAVANE_AI_MODEL) return rules(prompt)
  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal: AbortSignal.timeout(3200),
      headers: {
        authorization: 'Bearer ' + process.env.BRIEFAVANE_AI_KEY,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: process.env.BRIEFAVANE_AI_MODEL,
        max_completion_tokens: 160,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'Classify a business lead workspace question. Return JSON with filter (all, email, phone, both) and view (evidence, compare, unsupported). Use unsupported for requests outside viewing lead contacts and source evidence. Never generate prose.',
          },
          { role: 'user', content: prompt },
        ],
      }),
    })
    if (!response.ok) return rules(prompt)
    const data = await response.json()
    const result = JSON.parse(data.choices[0].message.content) as {
      filter: Filter
      view: View | 'unsupported'
    }
    if (result.view === 'unsupported') return null
    if (
      ['all', 'email', 'phone', 'both'].includes(result.filter) &&
      ['evidence', 'compare'].includes(result.view)
    )
      return result as { filter: Filter; view: View }
  } catch {
    /* The bounded local resolver handles provider and format failures. */
  }
  return rules(prompt)
}

export function assistantRoutes(app: FastifyInstance) {
  let active = 0
  app.post('/api/assistant', async (req, reply) => {
    const { prompt, ids } = (req.body ?? {}) as { prompt?: unknown; ids?: unknown }
    if (
      typeof prompt !== 'string' ||
      !prompt.trim() ||
      prompt.length > 350 ||
      !Array.isArray(ids) ||
      ids.length > 100 ||
      ids.some((id) => typeof id !== 'string')
    )
      return reply.code(400).send({ message: 'The lead question or selection is invalid.' })
    if (active >= 3)
      return reply.code(429).send({ message: 'The assistant is busy. Try again in a moment.' })
    active++
    try {
      const plan = await interpret(prompt)
      if (!plan)
        return {
          message:
            'Ask about published contacts, matching businesses, or source evidence on this page.',
          rows: [],
        }
      const state = getWorkspace(workspaceId(req, reply))
      const snapshots = new Map(
        [...(state.liveResults ?? []), ...state.leads.flatMap((l) => l.snapshot ?? [])].map((r) => [
          r.id,
          r,
        ]),
      )
      const scoped = [...new Set<string>(ids)].flatMap(
        (id) => snapshots.get(id) ?? inventory.get(id) ?? [],
      )
      const named = scoped.filter((row) => prompt.toLowerCase().includes(row.name.toLowerCase()))
      const selected = named.length ? named : scoped
      const rows = selected.filter((row) =>
        plan.filter === 'both'
          ? row.email && row.phone
          : plan.filter === 'email'
            ? row.email
            : plan.filter === 'phone'
              ? row.phone
              : true,
      )
      return { message: rows.length + ' matching businesses in this view.', rows: rows.slice(0, 8) }
    } finally {
      active--
    }
  })
}
