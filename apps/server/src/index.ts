import { accountRoutes, accountFor, requiresAccount } from './users/account.js'
import { outreachRoutes } from './connections/outreach.js'
import { mondayRoutes } from './watchlists/routes.js'
import { researchEmailRoutes } from './connections/research-email.routes.js'
import { emailRoutes } from './connections/email.routes.js'
import { goalRoutes } from './onboarding/goal.routes.js'
import Fastify from 'fastify'
import helmet from '@fastify/helmet'
import { readFile } from 'node:fs/promises'
import { resolve, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { userRoutes } from './users/user.routes.js'
import { leadRoutes } from './leads/lead.routes.js'
import { connectionRoutes } from './connections/connection.routes.js'
import { assistantRoutes } from './searches/assistant.routes.js'

if (
  process.env.NODE_ENV === 'production' &&
  (!process.env.BRIEFAVANE_DB?.startsWith('/') ||
    (process.env.BRIEFAVANE_SESSION_KEY?.length ?? 0) < 32)
)
  throw Error(
    'Production requires an absolute persistent database path and a stable session key of at least 32 characters.',
  )
const app = Fastify({ logger: true, bodyLimit: 32_768 })
await app.register(helmet, {
  contentSecurityPolicy: { directives: { styleSrc: ["'self'"], scriptSrc: ["'self'"] } },
})
app.addHook('onRequest', async (req, reply) => {
  if (!req.url.startsWith('/api/')) return
  reply.header('cache-control', 'no-store')
  if (
    requiresAccount() &&
    !req.url.startsWith('/api/auth/') &&
    req.url.split('?')[0] !== '/api/health' &&
    !accountFor(req)
  )
    return reply.code(401).send({ message: 'Sign in to continue.' })
  if (
    req.method !== 'GET' &&
    (req.headers['x-briefavane'] !== '1' ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin'))
  ) {
    return reply.code(403).send({ message: 'Cross-origin request rejected.' })
  }
})
accountRoutes(app)
goalRoutes(app)
userRoutes(app)
leadRoutes(app)
mondayRoutes(app)
connectionRoutes(app)
emailRoutes(app)
researchEmailRoutes(app)
outreachRoutes(app)
assistantRoutes(app)
app.get('/api/health', () => ({ status: 'ok' }))
const dist = fileURLToPath(new URL('../../web/dist/', import.meta.url))
const mime: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
}
app.get('/assets/:file', async (req, reply) => {
  const { file } = req.params as { file: string }
  if (!/^[\w.-]+$/.test(file) || !mime[extname(file)]) return reply.code(404).send()
  try {
    return reply.type(mime[extname(file)]).send(await readFile(resolve(dist, 'assets', file)))
  } catch {
    return reply.code(404).send()
  }
})
app.get('/*', async (_req, reply) =>
  reply.type('text/html').send(await readFile(resolve(dist, 'index.html'))),
)
await app.listen({ port: Number(process.env.PORT ?? 4173), host: '127.0.0.1' })
