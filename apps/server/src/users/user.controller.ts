import type { FastifyReply, FastifyRequest } from 'fastify'
import { session } from './user.services.js'
export function workspaceId(req: FastifyRequest, reply: FastifyReply) {
  const current = session(req.headers.cookie)
  if (current.fresh) {
    const secure = process.env.BRIEFAVANE_HTTPS === '1' ? '; Secure' : ''
    reply.header(
      'set-cookie',
      'briefavane=' + current.cookie + '; HttpOnly; SameSite=Strict; Path=/' + secure,
    )
  }
  return current.id
}
