import type { FastifyInstance } from 'fastify'
import { createCipheriv, hkdfSync, randomBytes, randomUUID } from 'node:crypto'
import { emailProviders, type EmailProvider } from '@briefavane/core'
import { workspaceId } from '../users/user.controller.js'
import {
  getWorkspace,
  saveWorkspace,
  emailConnection,
  storeEmailConnection,
  disconnectEmail,
} from '../users/user.repository.js'

export function emailRoutes(app: FastifyInstance, request: typeof fetch = fetch) {
  app.post('/api/email/templates', (req, reply) => {
    const workspace = workspaceId(req, reply),
      state = getWorkspace(workspace)
    const { id, name, subject, body } = (req.body ?? {}) as Record<string, unknown>
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 100 ||
      typeof subject !== 'string' ||
      !subject.trim() ||
      subject.length > 200 ||
      typeof body !== 'string' ||
      !body.trim() ||
      body.length > 8000
    )
      return reply
        .code(400)
        .send({ message: 'Enter a name, subject and message within the field limits.' })
    const templates = (state.templates ??= [])
    if (id !== undefined && !templates.some((t) => t.id === id))
      return reply.code(404).send({ message: 'Template no longer exists.' })
    if (!id && templates.length >= 100)
      return reply.code(400).send({ message: 'Workspace template limit reached.' })
    const item = {
      id: typeof id === 'string' ? id : randomUUID(),
      name: name.trim(),
      subject: subject.trim(),
      body: body.trim(),
    }
    state.templates = [item, ...templates.filter((t) => t.id !== item.id)]
    saveWorkspace(workspace, state)
    return item
  })
  app.get('/api/email/connection', (req, reply) => ({
    provider: emailConnection(workspaceId(req, reply)),
  }))
  app.delete('/api/email/connection', (req, reply) => {
    disconnectEmail(workspaceId(req, reply))
    return { provider: null }
  })
  app.post('/api/email/connection', async (req, reply) => {
    const workspace = workspaceId(req, reply)
    const { provider, key } = (req.body ?? {}) as { provider: EmailProvider; key: unknown }
    if (
      !emailProviders.includes(provider) ||
      typeof key !== 'string' ||
      !key.trim() ||
      key.length > 2048 ||
      /\s/.test(key)
    )
      return reply
        .code(400)
        .send({ message: 'Choose a supported provider and enter its API credential.' })
    const secret = process.env.BRIEFAVANE_SESSION_KEY
    if (!secret)
      return reply
        .code(503)
        .send({ message: 'Configure a persistent workspace secret before connecting email.' })
    try {
      const headers: Record<string, string> = { Accept: 'application/json' }
      if (provider === 'Postmark') headers['X-Postmark-Server-Token'] = key
      else headers.Authorization = 'Bearer ' + key
      const response = await request(
        provider === 'Postmark'
          ? 'https://api.postmarkapp.com/server'
          : 'https://api.resend.com/domains?limit=1',
        { headers, redirect: 'error', signal: AbortSignal.timeout(10000) },
      )
      await response.body?.cancel()
      if (!response.ok)
        return reply.code(400).send({
          message:
            provider + ' could not verify that credential. Check its permissions and try again.',
        })
    } catch {
      return reply.code(502).send({ message: 'Could not reach the email provider. Try again.' })
    }
    const iv = randomBytes(12)
    const cipher = createCipheriv(
      'aes-256-gcm',
      Buffer.from(hkdfSync('sha256', secret, workspace, 'briefavane/email/v1', 32)),
      iv,
    )
    cipher.setAAD(Buffer.from(provider))
    const encrypted = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()])
    storeEmailConnection(workspace, provider, Buffer.concat([iv, cipher.getAuthTag(), encrypted]))
    return { provider }
  })
}
