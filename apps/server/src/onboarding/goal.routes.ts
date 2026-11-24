import type { FastifyInstance } from 'fastify'
import { workspaceId } from '../users/user.controller.js'
import { getWorkspace, saveWorkspace } from '../users/user.repository.js'
import { interpretGoal, validGoal } from './goal.services.js'
export function goalRoutes(app: FastifyInstance) {
  let active = 0,
    calls = 0,
    windowStart = Date.now()
  app.post('/api/onboarding/interpret', async (req, reply) => {
    const brief = (req.body as { brief?: unknown } | null)?.brief
    if (typeof brief !== 'string' || !brief.trim() || brief.length > 600)
      return reply.code(400).send({ message: 'Enter a brief of 1–600 characters.' })
    if (Date.now() - windowStart >= 60000) {
      calls = 0
      windowStart = Date.now()
    }
    const key = process.env.BRIEFAVANE_GEMINI_KEY
    if (!key || active >= 3 || calls >= 15) return interpretGoal(brief.trim(), '')
    active++
    calls++
    try {
      return await interpretGoal(brief.trim(), key)
    } finally {
      active--
    }
  })
  app.put('/api/workspace/goal', (req, reply) => {
    if (!validGoal(req.body) || !req.body.kind)
      return reply.code(400).send({ message: 'Choose a goal and keep fields within their limits.' })
    const id = workspaceId(req, reply),
      state = getWorkspace(id)
    state.goal = req.body
    saveWorkspace(id, state)
    return state.goal
  })
  app.delete('/api/workspace/goal', (req, reply) => {
    const id = workspaceId(req, reply),
      state = getWorkspace(id)
    delete state.goal
    saveWorkspace(id, state)
    return { removed: true }
  })
}
