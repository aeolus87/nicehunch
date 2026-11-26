import type { FastifyInstance } from 'fastify'
import { workspaceId } from './user.controller.js'
import { getWorkspace } from './user.repository.js'
export function userRoutes(app: FastifyInstance) {
  app.get('/api/workspace', (req, reply) => {
    const state = getWorkspace(workspaceId(req, reply))
    delete state.watchResults
    return state
  })
}
