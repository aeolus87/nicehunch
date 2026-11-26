import { randomUUID } from 'node:crypto'
import {
  personalize,
  watchMarkets,
  watchTargets,
  watchContacts,
  type DirectoryBrief,
  type DirectoryWatch,
} from '@briefavane/core'
import type { FastifyInstance } from 'fastify'
import { elements, type Element } from '../discovery/directory.js'
import { workspaceDatabase as db, getWorkspace, saveWorkspace } from '../users/user.repository.js'
import { workspaceId } from '../users/user.controller.js'
import { inventory } from '../searches/search.services.js'
import { verifyDirectorySite } from '../discovery/website-batch.js'
import { nextMonday } from './monday.js'

const centers = {
  Sydney: '-33.8688,151.2093',
  Melbourne: '-37.8136,144.9631',
  Manila: '14.5995,120.9842',
  Manchester: '53.4808,-2.2426',
}
const tags = {
  'Dental clinics': ['amenity=dentist', 'healthcare=dentist'],
  Plumbers: ['craft=plumber'],
  Cafés: ['amenity=cafe'],
  Restaurants: ['amenity=restaurant'],
  Hairdressers: ['shop=hairdresser'],
  Hotels: ['tourism=hotel'],
  Pubs: ['amenity=pub'],
}
db.exec(
  "CREATE TABLE IF NOT EXISTS directory_watch (id TEXT PRIMARY KEY, workspace TEXT NOT NULL, brief TEXT NOT NULL, due TEXT NOT NULL, result TEXT NOT NULL, lease TEXT NOT NULL DEFAULT '', token TEXT NOT NULL DEFAULT '')",
)
db.exec(
  'CREATE TABLE IF NOT EXISTS directory_checks(watch TEXT NOT NULL, record TEXT NOT NULL,name TEXT NOT NULL,reason TEXT NOT NULL,source TEXT NOT NULL,checked TEXT NOT NULL,PRIMARY KEY(watch,record))',
)
db.exec(
  'CREATE TABLE IF NOT EXISTS directory_retry(watch TEXT NOT NULL,record TEXT NOT NULL,due TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(watch,record))',
)
db.exec(`CREATE TRIGGER IF NOT EXISTS directory_watch_cleanup AFTER DELETE ON directory_watch BEGIN
DELETE FROM directory_checks WHERE watch=OLD.id;
DELETE FROM directory_retry WHERE watch=OLD.id;
END`)
function list(workspace: string): DirectoryWatch[] {
  return db
    .prepare('SELECT * FROM directory_watch WHERE workspace=? ORDER BY rowid DESC')
    .all(workspace)
    .map((r) => ({
      ...JSON.parse(String(r.brief)),
      id: r.id,
      due: r.due,
      result: r.result,
      outcomes: db
        .prepare(
          'SELECT name,reason,source FROM directory_checks WHERE watch=? ORDER BY checked DESC,name LIMIT 250',
        )
        .all(r.id),
    }))
}
export async function runDirectory(
  workspace: string,
  id: string,
  scheduled = false,
  read = elements,
  verify = verifyDirectorySite,
  retryOnly = false,
) {
  const now = new Date(),
    token = randomUUID()
  const r = db
    .prepare(
      "UPDATE directory_watch SET lease=?,token=? WHERE workspace=? AND id=? AND lease<=? AND (?=0 OR (due<>'' AND due<=?)) RETURNING brief",
    )
    .get(
      new Date(+now + 120000).toISOString(),
      token,
      workspace,
      id,
      now.toISOString(),
      Number(scheduled),
      now.toISOString(),
    )
  if (!r)
    throw Object.assign(Error('Watchlist unavailable or already running.'), { statusCode: 409 })
  const brief: DirectoryBrief = JSON.parse(String(r.brief))
  try {
    const selectors = tags[brief.target]
      .map((pair) => {
        const [k, v] = pair.split('=')
        return 'nwr["' + k + '"="' + v + '"]["name"](around:15000,' + centers[brief.market] + ');'
      })
      .join('')
    const url = new URL('https://overpass-api.de/api/interpreter')
    url.searchParams.set('data', '[out:json][timeout:20];(' + selectors + ');out tags 250;')
    const retryIds = retryOnly
      ? db
          .prepare(
            "SELECT record FROM directory_retry WHERE watch=? AND due<=? AND due<>'' ORDER BY due,record LIMIT 12",
          )
          .all(id, now.toISOString())
          .map((r) => String(r.record))
      : []
    if (retryOnly) {
      const queries = retryIds.map((key) => {
        const m = /^live-osm-(node|way|relation)-(\d+)$/.exec(key)
        if (!m) throw Error('Invalid retry record')
        return m[1] + '(' + m[2] + ');'
      })
      url.searchParams.set('data', '[out:json][timeout:20];(' + queries.join('') + ');out tags;')
    }
    let rows: Element[],
      coverage = retryOnly ? 'targeted retry' : '15 km radius'
    try {
      rows = await read(url, AbortSignal.timeout(9000))
    } catch {
      url.hostname = 'overpass.private.coffee'
      try {
        rows = await read(url, AbortSignal.timeout(9000))
      } catch {
        if (retryOnly)
          throw Error('Directory verification temporarily unavailable. Retry scheduled.')
        const [lat, lon] = centers[brief.market].split(',').map(Number)
        const tiles = await Promise.allSettled(
          [
            [0, 0],
            [0.025, 0],
            [-0.025, 0],
          ].map(async ([dy, dx]) => {
            const box = [lon + dx - 0.005, lat + dy - 0.004, lon + dx + 0.005, lat + dy + 0.004]
              .map((n) => n.toFixed(4))
              .join(',')
            return read(
              new URL('https://api.openstreetmap.org/api/0.6/map.json?bbox=' + box),
              AbortSignal.timeout(12000),
            )
          }),
        )
        const records = new Map<string, Element>()
        let completed = 0
        for (const tile of tiles)
          if (tile.status === 'fulfilled') {
            completed++
            for (const row of tile.value)
              if (
                row.tags?.name &&
                tags[brief.target].some((pair) => {
                  const [k, v] = pair.split('=')
                  return row.tags?.[k] === v
                })
              )
                records.set(row.type + '-' + row.id, row)
          }
        if (!completed)
          throw Object.assign(
            Error('All directory sources are temporarily unavailable. Try again later.'),
            { statusCode: 503 },
          )
        rows = [...records.values()].slice(0, 250)
        coverage = completed + ' of 3 inner-city map areas (partial coverage)'
      }
    }
    const previous = new Map(
      db
        .prepare('SELECT record,checked FROM directory_checks WHERE watch=?')
        .all(id)
        .map((r) => [String(r.record), String(r.checked)]),
    )
    const recordId = (row: (typeof rows)[number]) => 'live-osm-' + row.type + '-' + row.id
    rows.sort((a, b) =>
      (previous.get(recordId(a)) ?? '').localeCompare(previous.get(recordId(b)) ?? ''),
    )
    const checks = new Map<string, { reason: string; source?: string }>()
    if (brief.noSite) {
      const signal = AbortSignal.timeout(65000)
      const eligible = rows.filter(
        (r) =>
          r.tags?.name &&
          (!brief.contact.includes('Email') || r.tags.email || r.tags['contact:email']) &&
          (!brief.contact.toLowerCase().includes('phone') ||
            r.tags.phone ||
            r.tags['contact:phone']),
      )
      for (let i = 0; i < Math.min(eligible.length, 12) && !signal.aborted; i += 3) {
        await Promise.all(
          eligible.slice(i, Math.min(i + 3, 12)).map(async (r) => {
            try {
              checks.set(
                recordId(r),
                await verify(
                  r.tags!.name,
                  brief.market,
                  brief.target,
                  r.tags!,
                  AbortSignal.any([signal, AbortSignal.timeout(12000)]),
                ),
              )
            } catch {
              checks.set(recordId(r), { reason: 'Verification unavailable' })
            }
          }),
        )
      }
    }
    db.exec('BEGIN IMMEDIATE')
    try {
      const state = getWorkspace(workspace)
      if (retryOnly) {
        const returned = new Set(rows.map(recordId))
        for (const key of retryIds)
          if (!returned.has(key)) {
            db.prepare(
              "UPDATE directory_checks SET reason='Record no longer available',checked=? WHERE watch=? AND record=?",
            ).run(now.toISOString(), id, key)
            db.prepare('DELETE FROM directory_retry WHERE watch=? AND record=?').run(id, key)
          }
      }
      const template = state.templates?.find((t) => t.id === brief.templateId)
      if (brief.templateId && !template) throw Error('Selected template is unavailable.')
      const recordCheck = db.prepare('INSERT OR REPLACE INTO directory_checks VALUES(?,?,?,?,?,?)')
      let drafts = 0
      const existing = state.leads.map((l) => l.snapshot ?? inventory.get(l.id))
      const ids = new Set(state.leads.map((l) => l.id)),
        emails = new Set(existing.map((l) => l?.email?.toLowerCase())),
        phones = new Set(existing.map((l) => l?.phone?.replace(/\D/g, '')))
      const reasons = new Map<string, number>()
      const exclude = (reason: string) => reasons.set(reason, (reasons.get(reason) ?? 0) + 1)
      let saved = 0
      for (const row of rows) {
        const key = recordId(row)
        const source = 'https://www.openstreetmap.org/' + row.type + '/' + row.id
        function outcome(reason: string, evidence = source) {
          if (
            brief.weekly &&
            ['Insufficient independent evidence', 'Verification unavailable'].includes(reason)
          ) {
            db.prepare('INSERT OR IGNORE INTO directory_retry(watch,record,due) VALUES(?,?,?)').run(
              id,
              key,
              new Date(+now + 3600000).toISOString(),
            )
            if (retryOnly)
              db.prepare(
                "UPDATE directory_retry SET attempts=attempts+1,due=CASE WHEN attempts>=1 THEN '' ELSE ? END WHERE watch=? AND record=?",
              ).run(new Date(+now + 86400000).toISOString(), id, key)
          } else db.prepare('DELETE FROM directory_retry WHERE watch=? AND record=?').run(id, key)
          exclude(reason)
          recordCheck.run(
            id,
            key,
            row.tags?.name ?? key,
            reason,
            /^https?:\/\//i.test(evidence) ? evidence : source,
            now.toISOString(),
          )
        }
        const t = row.tags
        if (
          !t?.name ||
          !['node', 'way', 'relation'].includes(row.type) ||
          !Number.isSafeInteger(row.id)
        ) {
          outcome('invalid record')
          continue
        }
        const email = (t['contact:email'] || t.email || '').trim().split(';')[0]
        const phone = (t['contact:phone'] || t.phone || '').trim().split(';')[0]
        const publicEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : undefined
        const publicPhone =
          /^[+\d().\s-]+$/.test(phone) && phone.replace(/\D/g, '').length >= 7 ? phone : undefined
        const missingEmail = (brief.contact.includes('Email') || !!template) && !publicEmail
        const missingPhone = brief.contact.toLowerCase().includes('phone') && !publicPhone
        if (missingEmail || missingPhone) {
          outcome(
            missingEmail && missingPhone
              ? 'missing email and phone'
              : missingEmail
                ? 'missing email'
                : 'missing phone',
          )
          continue
        }
        const leadId = 'live-osm-' + row.type + '-' + row.id,
          phoneKey = publicPhone?.replace(/\D/g, '')
        if (
          ids.has(leadId) ||
          (publicEmail && emails.has(publicEmail.toLowerCase())) ||
          (phoneKey && phones.has(phoneKey))
        ) {
          outcome('already saved or duplicate contact')
          continue
        }
        const check = checks.get(key)
        if (brief.noSite && check?.reason !== 'No standalone site found') {
          if (check) outcome(check.reason, check.source)
          else {
            exclude('awaiting website check')
            db.prepare("INSERT OR IGNORE INTO directory_checks VALUES(?,?,?,?,?,'')").run(
              id,
              key,
              t.name,
              'Awaiting website check',
              source,
            )
          }
          continue
        }
        if (state.leads.length >= 500) throw Error('Workspace shortlist is full.')
        const snapshot = {
          id: leadId,
          name: t.name,
          market: brief.market,
          kind: brief.target,
          address: [t['addr:housenumber'], t['addr:street'], t['addr:suburb']]
            .filter(Boolean)
            .join(' '),
          email: publicEmail,
          phone: publicPhone,
          source: 'https://www.openstreetmap.org/' + row.type + '/' + row.id,
          websitePresence: check?.reason,
          signal: check ? check.reason + ' · ' + check.source : 'Public directory record',
          checked: now.toISOString(),
        }
        if (template && publicEmail) {
          const draft = {
            leadId,
            name: t.name,
            email: publicEmail,
            subject: personalize(template.subject, snapshot),
            body: personalize(template.body, snapshot),
            created: now.toISOString(),
            source,
            reviewed: false,
          }
          const inserted = db
            .prepare(
              'INSERT OR IGNORE INTO review_drafts(workspace,lead,email,phone,data) VALUES(?,?,?,?,?)',
            )
            .run(
              workspace,
              leadId,
              publicEmail.toLowerCase(),
              phoneKey || leadId,
              JSON.stringify(draft),
            )
          if (!inserted.changes) {
            outcome('duplicate outreach contact')
            continue
          }
          drafts++
        }
        recordCheck.run(
          id,
          key,
          t.name,
          template ? 'Draft queued' : 'Lead saved',
          check?.source ?? source,
          now.toISOString(),
        )
        db.prepare('DELETE FROM directory_retry WHERE watch=? AND record=?').run(id, key)
        state.leads.unshift({
          id: leadId,
          snapshot,
          status: 'Shortlisted',
          notes: '',
          savedAt: snapshot.checked,
        })
        ids.add(leadId)
        if (publicEmail) emails.add(publicEmail.toLowerCase())
        if (phoneKey) phones.add(phoneKey)
        saved++
      }
      const updated = db
        .prepare(
          "UPDATE directory_watch SET result=?,lease='',token='',due=CASE WHEN ?=1 THEN ? ELSE due END WHERE workspace=? AND id=? AND token=?",
        )
        .run(
          now.toISOString().slice(0, 10) +
            ' · ' +
            coverage +
            ' · ' +
            rows.length +
            (retryOnly ? ' records rechecked · ' : ' directory records checked · ') +
            saved +
            ' new leads saved' +
            (template ? ' · ' + drafts + ' drafts queued' : '') +
            (reasons.size
              ? ' · ' + [...reasons].map(([label, count]) => count + ' ' + label).join(' · ')
              : ''),
          Number(scheduled),
          nextMonday(now),
          workspace,
          id,
          token,
        )
      if (!updated.changes) throw Error('Watchlist changed during this run.')
      saveWorkspace(workspace, state)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  } catch (e) {
    db.prepare(
      "UPDATE directory_watch SET result=?, lease=?,token='' WHERE workspace=? AND id=? AND token=?",
    ).run(
      'Run failed · ' + (e instanceof Error ? e.message : 'Directory unavailable'),
      scheduled || retryOnly ? new Date(+now + 3600000).toISOString() : '',
      workspace,
      id,
      token,
    )
    throw e
  }
}
export function directoryWatchRoutes(app: FastifyInstance) {
  app.get('/api/directory-watches', (req, reply) => list(workspaceId(req, reply)))
  app.post('/api/directory-watches', (req, reply) => {
    const workspace = workspaceId(req, reply),
      b = (req.body ?? {}) as DirectoryBrief
    if (
      !watchMarkets.includes(b.market) ||
      !watchTargets.includes(b.target) ||
      !watchContacts.includes(b.contact) ||
      typeof b.weekly !== 'boolean'
    )
      return reply
        .code(400)
        .send({ message: 'Choose a supported market, business type, contact rule and schedule.' })
    if (
      (b.noSite !== undefined && typeof b.noSite !== 'boolean') ||
      (b.templateId !== undefined &&
        !getWorkspace(workspace).templates?.some((t) => t.id === b.templateId))
    )
      return reply.code(400).send({ message: 'Choose a saved template and website rule.' })
    if (list(workspace).length >= 20)
      return reply.code(400).send({ message: 'Workspace watchlist limit reached.' })
    db.prepare('INSERT INTO directory_watch(id,workspace,brief,due,result) VALUES(?,?,?,?,?)').run(
      randomUUID(),
      workspace,
      JSON.stringify({
        market: b.market,
        target: b.target,
        contact: b.contact,
        weekly: b.weekly,
        noSite: b.noSite,
        templateId: b.templateId,
      }),
      b.weekly ? nextMonday() : '',
      'Ready to run',
    )
    return list(workspace)
  })
  app.post('/api/directory-watches/:id/run', async (req, reply) => {
    const workspace = workspaceId(req, reply)
    await runDirectory(workspace, (req.params as { id: string }).id)
    return list(workspace)
  })
  app.delete('/api/directory-watches/:id', (req, reply) => {
    const workspace = workspaceId(req, reply)
    db.prepare('DELETE FROM directory_watch WHERE workspace=? AND id=?').run(
      workspace,
      (req.params as { id: string }).id,
    )
    return list(workspace)
  })
  const tick = () => {
    const now = new Date().toISOString()
    const r = db
      .prepare(
        "SELECT workspace,id FROM directory_watch WHERE due<>'' AND due<=? AND lease<=? ORDER BY due LIMIT 1",
      )
      .get(now, now)
    if (r) {
      void runDirectory(String(r.workspace), String(r.id), true).catch((e) => app.log.error(e))
      return
    }
    const retry = db
      .prepare(
        "SELECT w.id,w.workspace FROM directory_watch w JOIN directory_retry r ON w.id=r.watch WHERE w.due<>'' AND w.lease<=? AND r.due<>'' AND r.due<=? ORDER BY r.due LIMIT 1",
      )
      .get(now, now)
    if (retry)
      void runDirectory(
        String(retry.workspace),
        String(retry.id),
        false,
        elements,
        verifyDirectorySite,
        true,
      ).catch((e) => app.log.error(e))
  }
  const timer = setInterval(tick, 30000)
  timer.unref()
  app.addHook('onClose', async () => clearInterval(timer))
}
