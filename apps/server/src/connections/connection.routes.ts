import { createHash, randomBytes } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { workspaceId } from '../users/user.controller.js'
import {
  createGrant,
  listGrants,
  lookupGrant,
  revokeGrant,
  getWorkspace,
  saveWorkspace,
} from '../users/user.repository.js'
import { inventory } from '../searches/search.services.js'

const hash = (token: string) => createHash('sha256').update(token).digest('hex')
const versions = ['2025-11-25', '2025-06-18', '2025-03-26']

export function connectionRoutes(app: FastifyInstance) {
  app.get('/api/connections', (req, reply) => listGrants(workspaceId(req, reply)))
  app.post('/api/connections', (req, reply) => {
    const workspace = workspaceId(req, reply)
    const { client } = (req.body ?? {}) as { client?: string }
    if (client !== 'Claude' && client !== 'Codex')
      return reply.code(400).send({ message: 'Choose Claude or Codex.' })
    const token = randomBytes(32).toString('base64url')
    createGrant(workspace, client, hash(token))
    return { token }
  })
  app.delete('/api/connections/:client', (req, reply) => {
    revokeGrant(workspaceId(req, reply), (req.params as { client: string }).client)
    return { revoked: true }
  })
  app.post('/mcp', (req, reply) => {
    reply.header('cache-control', 'no-store')
    if (req.headers.origin) {
      try {
        if (new URL(req.headers.origin).host !== req.headers.host) return reply.code(403).send()
      } catch {
        return reply.code(403).send()
      }
    }
    const token = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1]
    const workspace = token && lookupGrant(hash(token))
    if (!workspace)
      return reply
        .code(401)
        .header('www-authenticate', 'Bearer')
        .send({ message: 'Valid workspace connection required.' })
    const call = (req.body ?? {}) as {
      jsonrpc?: string
      id?: string | number | null
      method?: string
      params?: { name?: string; protocolVersion?: string }
    }
    const result = (payload: unknown) => ({ jsonrpc: '2.0', id: call.id ?? null, result: payload })
    const error = (code: number, message: string) => ({
      jsonrpc: '2.0',
      id: call.id ?? null,
      error: { code, message },
    })
    if (call.jsonrpc !== '2.0' || typeof call.method !== 'string')
      return error(-32600, 'Invalid request')
    if (call.id === undefined) return reply.code(202).send()
    if (call.method === 'initialize') {
      const requested = call.params?.protocolVersion ?? ''
      return result({
        protocolVersion: versions.includes(requested) ? requested : versions[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'Briefavane preview', version: '0.1.0' },
      })
    }
    if (call.method === 'ping') return result({})
    if (call.method === 'tools/list')
      return result({
        tools: [
          {
            name: 'read_saved_leads',
            description:
              'Read the first 50 saved business leads and their source evidence in the connected Briefavane workspace.',
            inputSchema: { type: 'object', properties: {}, additionalProperties: false },
          },
        ],
      })
    if (call.method === 'tools/call' && call.params?.name === 'read_saved_leads') {
      const state = getWorkspace(workspace)
      const leads = state.leads.slice(0, 50).flatMap((item) => {
        const source = item.snapshot ?? inventory.get(item.id)
        return source ? [{ ...source, status: item.status }] : []
      })
      state.usageEvents = [
        {
          date: new Date().toISOString(),
          source: 'MCP' as const,
          label: 'Read saved leads',
          results: leads.length,
        },
        ...(state.usageEvents ?? []),
      ].slice(0, 200)
      saveWorkspace(workspace, state)
      const payload = { total: state.leads.length, leads }
      return result({
        content: [{ type: 'text', text: JSON.stringify(payload) }],
        structuredContent: payload,
      })
    }
    return error(-32601, 'Method or tool unavailable')
  })
  app.get('/mcp', (_req, reply) => reply.code(405).header('allow', 'POST').send())
}
