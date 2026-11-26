import { randomUUID } from 'node:crypto'
import { clinicOutcome, personalize, type ReviewDraft, type WatchReview } from '@briefavane/core'
import { workspaceDatabase as db, getWorkspace, saveWorkspace } from '../users/user.repository.js'
import { freshBatch, nextSuburbs, type RetryClinic } from '../discovery/website-batch.js'
import { inventory } from '../searches/search.services.js'
db.exec(`CREATE TABLE IF NOT EXISTS monday_watch (
 workspace TEXT PRIMARY KEY, template TEXT NOT NULL, enabled INTEGER NOT NULL, due TEXT NOT NULL, retry TEXT NOT NULL DEFAULT '', lease TEXT NOT NULL DEFAULT '', token TEXT NOT NULL DEFAULT '', result TEXT NOT NULL DEFAULT ''
);CREATE TABLE IF NOT EXISTS review_drafts (
 workspace TEXT NOT NULL,lead TEXT NOT NULL,email TEXT NOT NULL,phone TEXT NOT NULL,data TEXT NOT NULL, reviewed INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(workspace,lead),UNIQUE(workspace,email),UNIQUE(workspace,phone)
)`)
db.exec(
  'CREATE TABLE IF NOT EXISTS watch_breakdown(workspace TEXT PRIMARY KEY, data TEXT NOT NULL)',
)
db.exec(`CREATE TABLE IF NOT EXISTS clinic_retry(workspace TEXT NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL,suburb TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,due TEXT NOT NULL,PRIMARY KEY(workspace,id));
CREATE INDEX IF NOT EXISTS clinic_retry_due ON clinic_retry(due,workspace);
CREATE TABLE IF NOT EXISTS watch_retry_report(workspace TEXT PRIMARY KEY,data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS watch_retry_migration(version INTEGER PRIMARY KEY);`)
const unresolved = (reason: string) =>
  [
    'Website lookup unavailable',
    'Insufficient independent evidence',
    'Ambiguous clinic identity',
    'Missing public email',
    'Missing public phone',
    'Missing public email and phone',
  ].includes(clinicOutcome(reason))
function enqueue(workspace: string, review: RetryClinic, due: string) {
  if (!/^live-osm-(node|relation|way)-\d+$/.test(review.id)) return
  db.prepare(
    'INSERT OR IGNORE INTO clinic_retry(workspace,id,name,suburb,due) VALUES(?,?,?,?,?)',
  ).run(workspace, review.id, review.name, review.suburb, due)
}
db.exec('BEGIN IMMEDIATE')
try {
  if (db.prepare('INSERT OR IGNORE INTO watch_retry_migration VALUES(1)').run().changes) {
    for (const row of db.prepare('SELECT workspace,data FROM watch_breakdown').all()) {
      for (const r of JSON.parse(String(row.data)).reviews ?? []) {
        if (unresolved(r.presence)) {
          const match = String(r.source).match(
            /^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/(\d+)$/,
          )
          enqueue(
            String(row.workspace),
            { ...r, id: r.id || (match && 'live-osm-' + match[1] + '-' + match[2]) },
            new Date(Date.now() + 3600000).toISOString(),
          )
        }
      }
    }
  }
  db.exec('COMMIT')
} catch (e) {
  db.exec('ROLLBACK')
  throw e
}
const localParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Australia/Sydney',
  weekday: 'short',
  hour: '2-digit',
  hourCycle: 'h23',
})
export function nextMonday(now = new Date()) {
  let time = Math.floor(+now / 3600000) * 3600000 + 3600000
  for (let i = 0; i < 170; i++, time += 3600000) {
    const parts = localParts.formatToParts(time)
    if (
      parts.some((p) => p.type === 'weekday' && p.value === 'Mon') &&
      parts.some((p) => p.type === 'hour' && p.value === '09')
    )
      return new Date(time).toISOString()
  }
  throw Error('Unable to determine Monday schedule')
}
export function reviewState(workspace: string): WatchReview {
  const s = db.prepare('SELECT * FROM monday_watch WHERE workspace=?').get(workspace)
  const queue = db
    .prepare(
      "SELECT count(CASE WHEN due<>'' THEN 1 END) AS pending,count(CASE WHEN due='' THEN 1 END) AS exhausted,min(nullif(due,'')) AS due FROM clinic_retry WHERE workspace=?",
    )
    .get(workspace)!
  return {
    schedule: s
      ? {
          templateId: String(s.template),
          enabled: !!s.enabled,
          nextRun: String(s.due),
          lastResult: String(s.result),
          retryQueue: {
            pending: Number(queue.pending),
            exhausted: Number(queue.exhausted),
            due: queue.due ? String(queue.due) : undefined,
          },
          nextAreas: nextSuburbs(getWorkspace(workspace).websiteBatch?.cursor ?? 0),
          retryReport:
            JSON.parse(
              String(
                db.prepare('SELECT data FROM watch_retry_report WHERE workspace=?').get(workspace)
                  ?.data ?? 'null',
              ),
            ) ?? undefined,
          breakdown:
            JSON.parse(
              String(
                db.prepare('SELECT data FROM watch_breakdown WHERE workspace=?').get(workspace)
                  ?.data ?? 'null',
              ),
            ) ?? undefined,
        }
      : null,
    drafts: db
      .prepare('SELECT data,reviewed FROM review_drafts WHERE workspace=? ORDER BY rowid DESC')
      .all(workspace)
      .map((r) => ({ ...JSON.parse(String(r.data)), reviewed: !!r.reviewed })),
  }
}
export function configure(workspace: string, templateId: string, enabled: boolean) {
  if (!getWorkspace(workspace).templates?.some((t) => t.id === templateId))
    throw Object.assign(Error('Choose a saved workspace template.'), { statusCode: 400 })
  db.prepare(
    `INSERT INTO monday_watch(workspace,template,enabled,due) VALUES(?,?,?,?) ON CONFLICT(workspace) DO UPDATE SET template=excluded.template,enabled=excluded.enabled,due=CASE WHEN monday_watch.enabled=0 THEN excluded.due ELSE monday_watch.due END,lease='',token='',retry=''`,
  ).run(workspace, templateId, Number(enabled), nextMonday())
}
const phoneKey = (s: string) => s.replace(/\D/g, '').replace(/^61/, '0')
export async function runNow(
  workspace: string,
  now = new Date(),
  discover = freshBatch,
  retry = false,
) {
  const token = randomUUID()
  const claimed = db
    .prepare('UPDATE monday_watch SET token=?,lease=? WHERE workspace=? AND lease<=?')
    .run(token, new Date(+now + 600000).toISOString(), workspace, now.toISOString())
  if (!claimed.changes)
    throw Object.assign(
      Error('Configure the watchlist first, or wait for its current run to finish.'),
      { statusCode: 409 },
    )
  const retries = retry
    ? db
        .prepare(
          "SELECT id,name,suburb FROM clinic_retry WHERE workspace=? AND due<>'' ORDER BY due,id LIMIT 4",
        )
        .all(workspace)
        .map((r) => ({ id: String(r.id), name: String(r.name), suburb: String(r.suburb) }))
    : undefined
  if (retries && !retries.length) {
    db.prepare("UPDATE monday_watch SET lease='',token='' WHERE workspace=? AND token=?").run(
      workspace,
      token,
    )
    throw Object.assign(Error('No pending clinic checks.'), { statusCode: 409 })
  }
  await executeBatch(workspace, token, now, discover, true, retries)
}
export async function runDue(now = new Date(), discover = freshBatch) {
  const token = randomUUID()
  const job = db
    .prepare(
      `UPDATE monday_watch SET token=?,lease=? WHERE workspace=(SELECT workspace FROM monday_watch WHERE enabled=1 AND due<=? AND retry<=? AND lease<=? ORDER BY due LIMIT 1) RETURNING workspace`,
    )
    .get(
      token,
      new Date(+now + 10 * 60000).toISOString(),
      now.toISOString(),
      now.toISOString(),
      now.toISOString(),
    )
  if (!job) {
    const ready = db
      .prepare(
        "UPDATE monday_watch SET token=?,lease=? WHERE workspace=(SELECT w.workspace FROM monday_watch w JOIN clinic_retry r ON r.workspace=w.workspace WHERE w.enabled=1 AND w.lease<=? AND r.due<>'' AND r.due<=? ORDER BY r.due LIMIT 1) RETURNING workspace",
      )
      .get(token, new Date(+now + 600000).toISOString(), now.toISOString(), now.toISOString())
    if (!ready) return
    const workspace = String(ready.workspace)
    const retries = db
      .prepare(
        "SELECT id,name,suburb FROM clinic_retry WHERE workspace=? AND due<>'' AND due<=? ORDER BY due,id LIMIT 4",
      )
      .all(workspace, now.toISOString())
      .map((r) => ({ id: String(r.id), name: String(r.name), suburb: String(r.suburb) }))
    await executeBatch(workspace, token, now, discover, false, retries)
    return
  }
  await executeBatch(String(job.workspace), token, now, discover, false)
}
async function executeBatch(
  workspace: string,
  token: string,
  now: Date,
  discover: typeof freshBatch,
  manual: boolean,
  retries?: RetryClinic[],
) {
  try {
    const initial = getWorkspace(workspace)
    const batch = await discover(
      initial.websiteBatch?.cursor ?? 0,
      new Set([
        ...(initial.websiteBatch?.seen ?? []).filter((id) => !retries?.some((r) => r.id === id)),
        ...(retries
          ? []
          : db
              .prepare('SELECT id FROM clinic_retry WHERE workspace=?')
              .all(workspace)
              .map((r) => String(r.id))),
        ...initial.leads.map((l) => l.id),
        ...(initial.liveResults ?? []).map((l) => l.id),
      ]),
      retries,
    )
    db.exec('BEGIN IMMEDIATE')
    try {
      const current = db
        .prepare('SELECT template FROM monday_watch WHERE workspace=? AND token=?')
        .get(workspace, token)
      if (!current) {
        if (manual) throw Error('Watchlist settings changed during the run. Please run again.')
        db.exec('ROLLBACK')
        return
      }
      const state = getWorkspace(workspace)
      const template = state.templates?.find((t) => t.id === current.template)
      if (!template) throw Error('Selected template is missing')
      const seen = new Set([
        ...(state.websiteBatch?.seen ?? []).filter((id) => !retries?.some((r) => r.id === id)),
        ...state.leads.map((l) => l.id),
        ...(state.liveResults ?? []).map((l) => l.id),
      ])
      const emails = new Set<string>(),
        phones = new Set<string>()
      for (const lead of [
        ...state.leads.map((l) => l.snapshot ?? inventory.get(l.id)),
        ...(state.liveResults ?? []),
      ]) {
        if (lead?.email) emails.add(lead.email.trim().toLowerCase())
        if (lead?.phone) phones.add(phoneKey(lead.phone))
      }
      let count = 0
      for (const lead of batch.rows) {
        if (
          !lead.phone ||
          !lead.email ||
          !lead.websitePresence ||
          !['No standalone site found', 'Social profile found'].includes(lead.websitePresence) ||
          seen.has(lead.id)
        )
          continue
        const email = lead.email.trim().toLowerCase(),
          phone = phoneKey(lead.phone)
        if (emails.has(email) || phones.has(phone)) continue
        const draft: ReviewDraft = {
          leadId: lead.id,
          name: lead.name,
          email: lead.email,
          subject: personalize(template.subject, lead),
          body: personalize(template.body, lead),
          source: lead.source,
          created: batch.checked,
          reviewed: false,
        }
        const inserted = db
          .prepare(
            'INSERT OR IGNORE INTO review_drafts(workspace,lead,email,phone,data) VALUES(?,?,?,?,?)',
          )
          .run(workspace, lead.id, email, phone, JSON.stringify(draft))
        if (!inserted.changes) continue
        if (state.leads.length >= 500) throw Error('Workspace shortlist is full')
        state.leads.unshift({
          id: lead.id,
          snapshot: lead,
          status: 'Shortlisted',
          notes: '',
          savedAt: batch.checked,
        })
        emails.add(email)
        phones.add(phone)
        seen.add(lead.id)
        count++
      }
      state.websiteBatch = {
        cursor: retries ? (state.websiteBatch?.cursor ?? 0) : batch.cursor,
        seen: [...new Set([...(state.websiteBatch?.seen ?? []), ...batch.ids])],
      }
      saveWorkspace(workspace, state)
      const failures = batch.reviews.filter(
        (r) => r.presence === 'Website lookup unavailable',
      ).length
      const result =
        batch.checked.slice(0, 10) +
        ' · ' +
        batch.reviews.length +
        ' checked · ' +
        count +
        ' drafts queued' +
        (batch.failed.length ? ' · directory unavailable: ' + batch.failed.join(', ') : '') +
        (failures ? ' · ' + failures + ' website checks unavailable' : '')
      if (retries)
        db.prepare("UPDATE monday_watch SET lease='',token='' WHERE workspace=?").run(workspace)
      else if (manual)
        db.prepare("UPDATE monday_watch SET result=?,lease='',token='' WHERE workspace=?").run(
          result,
          workspace,
        )
      else
        db.prepare(
          "UPDATE monday_watch SET due=?,result=?,lease='',retry='',token='' WHERE workspace=?",
        ).run(nextMonday(now), result, workspace)
      const queued = new Set(state.leads.slice(0, count).map((l) => l.id))
      const reviews = batch.reviews.map((r) => ({
        ...r,
        presence: queued.has(r.id)
          ? 'Draft queued'
          : ['No standalone site found', 'Social profile found'].includes(r.presence)
            ? 'Previously seen or duplicate contact'
            : r.presence,
      }))
      for (const review of reviews) {
        if (!unresolved(review.presence))
          db.prepare('DELETE FROM clinic_retry WHERE workspace=? AND id=?').run(
            workspace,
            review.id,
          )
        else if (retries)
          db.prepare(
            "UPDATE clinic_retry SET attempts=attempts+1,due=CASE WHEN attempts>=1 THEN '' ELSE ? END WHERE workspace=? AND id=?",
          ).run(new Date(+now + 86400000).toISOString(), workspace, review.id)
        else enqueue(workspace, review, new Date(+now + 3600000).toISOString())
      }
      const reportTable = retries ? 'watch_retry_report' : 'watch_breakdown'
      db.prepare(
        'INSERT INTO ' +
          reportTable +
          ' VALUES(?,?) ON CONFLICT(workspace) DO UPDATE SET data=excluded.data',
      ).run(workspace, JSON.stringify({ scope: batch.scope, checked: batch.checked, reviews }))
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  } catch (e) {
    if (retries) {
      db.exec('BEGIN IMMEDIATE')
      try {
        if (
          db
            .prepare("UPDATE monday_watch SET lease='',token='' WHERE workspace=? AND token=?")
            .run(workspace, token).changes
        )
          for (const r of retries)
            db.prepare('UPDATE clinic_retry SET due=? WHERE workspace=? AND id=?').run(
              new Date(+now + 3600000).toISOString(),
              workspace,
              r.id,
            )
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
      throw e
    }
    if (manual) {
      db.prepare(
        "UPDATE monday_watch SET result=?,lease='',token='' WHERE workspace=? AND token=?",
      ).run(e instanceof Error ? e.message : 'Research unavailable', workspace, token)
      throw e
    }
    db.prepare(
      "UPDATE monday_watch SET result=?,retry=?,lease='',token='' WHERE workspace=? AND token=?",
    ).run(
      (e instanceof Error ? e.message : 'Research unavailable') + ' · retry in one hour',
      new Date(+now + 3600000).toISOString(),
      workspace,
      token,
    )
  }
}
