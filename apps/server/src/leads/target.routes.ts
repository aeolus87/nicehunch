import { clinicCriteria, clinicTargetBrief } from '@briefavane/core'
import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { socialTargetArea, socialAreaCount, firstTargetArea } from '../discovery/social-target.js'
import { inventory } from '../searches/search.services.js'
import { workspaceId } from '../users/user.controller.js'
import { getWorkspace, saveWorkspace, workspaceDatabase as db } from '../users/user.repository.js'
import type { Lead } from './lead.model.js'
import type { WorkspaceState } from '../users/user.model.js'

export type TargetRun = {
  id: string
  target: number
  prompt?: string
  discoveryVersion?: number
  cursor: number
  area?: string
  done: boolean
  inspected: number
  rows: Lead[]
  reviews: { name: string; presence: string; source: string; evidence?: string[] }[]
  warnings: string[]
}
function keys(l: Partial<Lead>) {
  const phone = l.phone?.replace(/\D/g, '').replace(/^61/, '0')
  return [
    l.id && 'id:' + l.id,
    l.email && 'email:' + l.email.trim().toLowerCase(),
    phone && 'phone:' + phone,
    ...(l.socials || []).map((s) => 'social:' + s.url.toLowerCase().replace(/\/$/, '')),
  ].filter((v): v is string => !!v)
}
export function freshTargetRows(state: WorkspaceState, candidates: Lead[], limit: number) {
  const seen = new Set(state.leads.flatMap((l) => keys(l.snapshot ?? inventory.get(l.id) ?? l)))
  return candidates
    .filter((l) => {
      const ids = keys(l)
      if (ids.some((k) => seen.has(k))) return false
      ids.forEach((k) => seen.add(k))
      return true
    })
    .slice(0, limit)
}
function transaction<T>(fn: () => T) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const r = fn()
    db.exec('COMMIT')
    return r
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
export function targetRoutes(app: FastifyInstance, discover = socialTargetArea) {
  const pending = new Map<string, Promise<TargetRun>>()
  app.get(
    '/api/targets/current',
    (req, reply) => getWorkspace(workspaceId(req, reply)).targetRun ?? null,
  )
  app.post('/api/targets', (req, reply) => {
    const { target, prompt = clinicTargetBrief } = (req.body ?? {}) as {
      target: number
      prompt?: string
    }
    if (typeof prompt !== 'string' || !clinicCriteria(prompt))
      return reply
        .code(400)
        .send({ message: 'Describe Sydney dental clinics and the public contact you need.' })
    if (!Number.isInteger(target) || target < 1 || target > 100)
      return reply.code(400).send({ message: 'Choose 1 to 100 leads.' })
    const workspace = workspaceId(req, reply)
    return transaction(() => {
      const state = getWorkspace(workspace)
      if (
        state.targetRun &&
        !state.targetRun.done &&
        state.targetRun.discoveryVersion === 4 &&
        state.targetRun.prompt === prompt &&
        state.targetRun.target === target
      )
        return state.targetRun
      const run: TargetRun = {
        id: randomUUID(),
        target,
        cursor: 0,
        area: firstTargetArea,
        discoveryVersion: 4,
        prompt,
        done: false,
        inspected: 0,
        rows: [],
        reviews: [],
        warnings: [],
      }
      state.targetRun = run
      saveWorkspace(workspace, state)
      return run
    })
  })
  app.post('/api/targets/:id/step', async (req, reply) => {
    const workspace = workspaceId(req, reply)
    const before = getWorkspace(workspace)
    const run = before.targetRun
    const { id } = req.params as { id: string }
    if (!run || id !== run.id) return reply.code(404).send({ message: 'Search has been replaced.' })
    if (run.done || (req.body as { cursor?: number } | undefined)?.cursor !== run.cursor) return run
    const key = run.id + ':' + run.cursor
    const existing = pending.get(key)
    if (existing) return existing
    if (run.discoveryVersion !== 4)
      return reply
        .code(409)
        .send({ message: 'Start a new Find me search to use the updated contact rule.' })
    const saved = new Set(
      before.leads.flatMap((l) => {
        const row = l.snapshot ?? inventory.get(l.id)
        return [row?.source, row?.directory].filter((s): s is string => !!s)
      }),
    )
    const step = discover(run.cursor, saved, clinicCriteria(run.prompt ?? clinicTargetBrief))
      .then((batch) =>
        transaction(() => {
          const state = getWorkspace(workspace)
          const current = state.targetRun
          if (current?.id !== run.id)
            throw Object.assign(Error('Search has been replaced.'), { statusCode: 409 })
          if (current.cursor !== run.cursor) return current
          current.inspected += batch.inspected
          current.rows = freshTargetRows(state, [...current.rows, ...batch.rows], current.target)
          const freshIds = new Set(current.rows.map((l) => l.id))
          const savedSources = new Set(
            state.leads.flatMap((l) => {
              const snapshot = l.snapshot ?? inventory.get(l.id)
              return [snapshot?.source, snapshot?.directory].filter(Boolean)
            }),
          )
          const skipped = new Set(
            batch.rows.filter((l) => !freshIds.has(l.id)).map((l) => l.source),
          )
          current.reviews.push(
            ...batch.reviews.map((r) =>
              savedSources.has(r.source)
                ? { ...r, presence: 'Already saved in this workspace' }
                : skipped.has(r.source)
                  ? { ...r, presence: 'Already saved, duplicate, or beyond target' }
                  : r,
            ),
          )
          current.warnings.push(...batch.warnings)
          current.cursor++
          current.area = batch.nextArea
          current.done = current.rows.length >= current.target || current.cursor >= socialAreaCount
          const ids = new Set(current.rows.map((r) => r.id))
          state.liveResults = [
            ...current.rows,
            ...(state.liveResults ?? []).filter((r) => !ids.has(r.id)),
          ].slice(0, 300)
          if (current.done)
            state.searches = [
              {
                id: current.id,
                prompt: current.prompt ?? clinicTargetBrief,
                date: new Date().toISOString(),
                screened: current.inspected,
                matched: ids.size,
                market: 'Sydney',
                category: 'Dental clinic',
                contactIds: [...ids],
                contacts: ids.size,
              },
              ...state.searches,
            ].slice(0, 50)
          saveWorkspace(workspace, state)
          return current
        }),
      )
      .finally(() => pending.delete(key))
    pending.set(key, step)
    return step
  })
}
