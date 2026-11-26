import { accountFor, claimed, requiresAccount } from './account.js'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { session } from './user.services.js'
export function workspaceId(req: FastifyRequest, reply: FastifyReply) {
  const user = accountFor(req)
  if (user) return String(user.workspace)
  if (requiresAccount())
    throw Object.assign(Error('Sign in to open your workspace.'), { statusCode: 401 })
  const current = session(req.headers.cookie)
  if (!current.fresh && claimed(current.id))
    throw Object.assign(Error('Sign in to open your workspace.'), { statusCode: 401 })
  if (current.fresh) {
    const secure = process.env.BRIEFAVANE_HTTPS === '1' ? '; Secure' : ''
    reply.header(
      'set-cookie',
      'briefavane=' + current.cookie + '; HttpOnly; SameSite=Strict; Path=/' + secure,
    )
  }
  return current.id
}
