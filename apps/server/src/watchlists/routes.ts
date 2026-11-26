import type { FastifyInstance } from 'fastify'
import { workspaceId } from '../users/user.controller.js'
import { workspaceDatabase } from '../users/user.repository.js'
import { configure, reviewState, runDue, runNow } from './monday.js'
import { directoryWatchRoutes } from './directory.js'
export function mondayRoutes(app: FastifyInstance) {
  directoryWatchRoutes(app)
  app.get('/api/watchlists/monday', (req, reply) => reviewState(workspaceId(req, reply)))
  app.post('/api/watchlists/monday', (req, reply) => {
    const workspace = workspaceId(req, reply),
      { templateId, enabled } = (req.body ?? {}) as Record<string, unknown>
    if (typeof templateId !== 'string' || typeof enabled !== 'boolean')
      return reply.code(400).send({ message: 'Choose a template and schedule.' })
    configure(workspace, templateId, enabled)
    return reviewState(workspace)
  })
  app.post('/api/watchlists/monday/run', async (req, reply) => {
    const id = workspaceId(req, reply)
    await runNow(id)
    return reviewState(id)
  })
  app.post('/api/watchlists/monday/retry', async (req, reply) => {
    const id = workspaceId(req, reply)
    await runNow(id, undefined, undefined, true)
    return reviewState(id)
  })
  app.post('/api/watchlists/review', (req, reply) => {
    const workspace = workspaceId(req, reply),
      { leadId } = (req.body ?? {}) as Record<string, unknown>
    if (
      typeof leadId !== 'string' ||
      !workspaceDatabase
        .prepare('UPDATE review_drafts SET reviewed=1 WHERE workspace=? AND lead=?')
        .run(workspace, leadId).changes
    )
      return reply.code(404).send({ message: 'Draft not found.' })
    return reviewState(workspace)
  })
  const tick = () => {
    void runDue().catch((error) => app.log.error(error))
  }
  const timer = setInterval(tick, 30000)
  timer.unref()
  app.addHook('onReady', async () => {
    tick()
  })
  app.addHook('onClose', async () => {
    clearInterval(timer)
  })
}
