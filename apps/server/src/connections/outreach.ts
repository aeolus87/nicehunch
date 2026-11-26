import { createDecipheriv, hkdfSync, randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import type { ReviewDraft } from '@briefavane/core'
import { workspaceDatabase as db, getWorkspace, saveWorkspace } from '../users/user.repository.js'
import { workspaceId } from '../users/user.controller.js'
const mailbox = /^[^<>\s@+,;]+@[a-z0-9.-]+\.[a-z]+$/i
db.exec(`CREATE TABLE IF NOT EXISTS outreach_settings(workspace TEXT PRIMARY KEY,sender TEXT NOT NULL,inbound TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS outreach_mail(workspace TEXT NOT NULL,lead TEXT NOT NULL,provider TEXT NOT NULL,email TEXT NOT NULL,alias TEXT NOT NULL UNIQUE,status TEXT NOT NULL,message TEXT NOT NULL DEFAULT '',poll INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(workspace,lead));
CREATE TABLE IF NOT EXISTS suppressed_contacts(workspace TEXT NOT NULL,email TEXT NOT NULL,reason TEXT NOT NULL,PRIMARY KEY(workspace,email));
CREATE TABLE IF NOT EXISTS outreach_reply(workspace TEXT NOT NULL,lead TEXT NOT NULL,event TEXT NOT NULL,quote TEXT NOT NULL,interest INTEGER NOT NULL,PRIMARY KEY(workspace,event));`)
// Track successful provider reads independently of the next retry deadline.
if (
  !db
    .prepare('PRAGMA table_info(outreach_mail)')
    .all()
    .some((col) => col.name === 'checked')
) {
  db.exec('ALTER TABLE outreach_mail ADD COLUMN checked INTEGER NOT NULL DEFAULT 0')
}
db.prepare("UPDATE outreach_mail SET checked=? WHERE checked=0 AND status='Accepted'").run(
  Date.now(),
)
function connection(workspace: string) {
  const row = db
    .prepare('SELECT provider,credential FROM email_connections WHERE workspace=?')
    .get(workspace)
  if (!row || !process.env.BRIEFAVANE_SESSION_KEY)
    throw Error('Connect an email provider in Connections.')
  const value = Buffer.from(row.credential as Uint8Array),
    provider = String(row.provider)
  const cipher = createDecipheriv(
    'aes-256-gcm',
    Buffer.from(
      hkdfSync('sha256', process.env.BRIEFAVANE_SESSION_KEY, workspace, 'briefavane/email/v1', 32),
    ),
    value.subarray(0, 12),
  )
  cipher.setAAD(Buffer.from(provider))
  cipher.setAuthTag(value.subarray(12, 28))
  const key = Buffer.concat([cipher.update(value.subarray(28)), cipher.final()]).toString()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }
  if (provider === 'Postmark') headers['X-Postmark-Server-Token'] = key
  else headers.Authorization = 'Bearer ' + key
  return { provider, headers }
}
function stage(workspace: string, id: string, status: 'Replied' | 'Contacted') {
  const state = getWorkspace(workspace),
    lead = state.leads.find((l) => l.id === id)
  if (
    lead &&
    (lead.status === 'Shortlisted' || (status === 'Replied' && lead.status === 'Contacted'))
  ) {
    lead.status = status
    lead.statusAt = new Date().toISOString()
    saveWorkspace(workspace, state)
  }
}
export async function sendApproved(workspace: string, id: string, request = fetch) {
  const previous = db
    .prepare('SELECT status FROM outreach_mail WHERE workspace=? AND lead=?')
    .get(workspace, id)
  if (previous?.status === 'Accepted') return
  if (previous)
    throw Error('Delivery needs reconciliation in the provider dashboard before another send.')
  const config = db
    .prepare('SELECT sender,inbound FROM outreach_settings WHERE workspace=?')
    .get(workspace)
  if (!config) throw Error('Set your verified sender and receiving address in Connections.')
  const row = db
    .prepare('SELECT data FROM review_drafts WHERE workspace=? AND lead=?')
    .get(workspace, id)
  const lead = getWorkspace(workspace).leads.find((l) => l.id === id)
  if (!row || !lead || lead.status === 'Dismissed') throw Error('No eligible draft for this lead.')
  const d: ReviewDraft = JSON.parse(String(row.data)),
    { provider, headers } = connection(workspace),
    pm = provider === 'Postmark'
  if (
    db
      .prepare('SELECT 1 FROM suppressed_contacts WHERE workspace=? AND email=?')
      .get(workspace, d.email.trim().toLowerCase())
  )
    throw Error('Outreach is blocked for this address.')
  const [local, domain] = String(config.inbound).split('@'),
    token = randomUUID(),
    alias = local + '+' + token.replaceAll('-', '').slice(0, 24) + '@' + domain
  db.prepare(
    "INSERT INTO outreach_mail(workspace,lead,provider,email,alias,status) VALUES(?,?,?,?,?,'Pending confirmation')",
  ).run(workspace, id, provider, d.email, alias)
  const result = await request(
    pm ? 'https://api.postmarkapp.com/email' : 'https://api.resend.com/emails',
    {
      method: 'POST',
      headers: pm ? headers : { ...headers, 'Idempotency-Key': token },
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify(
        pm
          ? {
              From: config.sender,
              To: d.email,
              Subject: d.subject,
              TextBody: d.body,
              ReplyTo: alias,
              Metadata: { briefavane: alias },
            }
          : {
              from: config.sender,
              to: [d.email],
              subject: d.subject,
              text: d.body,
              reply_to: alias,
            },
      ),
    },
  )
  if (!result.ok) {
    if ([400, 401, 403, 422, 429].includes(result.status))
      db.prepare('DELETE FROM outreach_mail WHERE workspace=? AND lead=?').run(workspace, id)
    throw Error('Provider returned ' + result.status + '. Check the sender and provider dashboard.')
  }
  const payload = await result.json(),
    message = pm ? payload.MessageID : payload.id
  if (typeof message !== 'string' || !message) throw Error('Provider acceptance is unconfirmed.')
  recordAccepted(workspace, id, message)
}
function recordAccepted(workspace: string, id: string, message: string) {
  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare(
      "UPDATE outreach_mail SET status='Accepted',message=?,checked=? WHERE workspace=? AND lead=?",
    ).run(message, Date.now(), workspace, id)
    db.prepare('UPDATE review_drafts SET reviewed=1 WHERE workspace=? AND lead=?').run(
      workspace,
      id,
    )
    stage(workspace, id, 'Contacted')
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
function suppress(workspace: string, id: string, email: string, reason: string) {
  db.prepare('INSERT OR REPLACE INTO suppressed_contacts VALUES(?,?,?)').run(
    workspace,
    email.trim().toLowerCase(),
    reason,
  )
  db.prepare('UPDATE outreach_mail SET status=? WHERE workspace=? AND lead=?').run(
    reason,
    workspace,
    id,
  )
}
export async function reconcile(workspace: string, id: string, message: string, request = fetch) {
  const row = db
    .prepare(
      "SELECT provider,email,alias FROM outreach_mail WHERE workspace=? AND lead=? AND status='Pending confirmation'",
    )
    .get(workspace, id)
  if (!row) throw Error('No unconfirmed delivery for this lead.')
  const { provider, headers } = connection(workspace),
    pm = provider === 'Postmark'
  if (provider !== row.provider) throw Error('Reconnect the original provider to confirm delivery.')
  const res = await request(
    (pm ? 'https://api.postmarkapp.com/messages/outbound/' : 'https://api.resend.com/emails/') +
      encodeURIComponent(message) +
      (pm ? '/details' : ''),
    { headers, redirect: 'error', signal: AbortSignal.timeout(12000) },
  )
  if (!res.ok) throw Error('Provider could not confirm that message ID.')
  const data = await res.json()
  const recipients = pm ? data.Recipients : data.to
  const tagged = pm
    ? data.Metadata?.briefavane === row.alias || data.ReplyTo === row.alias
    : Array.isArray(data.reply_to) && data.reply_to.includes(row.alias)
  if (
    (pm ? data.MessageID : data.id) !== message ||
    !tagged ||
    !Array.isArray(recipients) ||
    !recipients.some(
      (v: unknown) => typeof v === 'string' && v.toLowerCase() === String(row.email).toLowerCase(),
    )
  )
    throw Error('Message does not match this draft and recipient.')
  recordAccepted(workspace, id, message)
}
export async function syncReply(request = fetch) {
  const r = db
    .prepare(
      "UPDATE outreach_mail SET poll=? WHERE rowid=(SELECT m.rowid FROM outreach_mail m JOIN email_connections c ON c.workspace=m.workspace AND c.provider=m.provider WHERE m.status='Accepted' AND m.poll<=? ORDER BY m.poll LIMIT 1) RETURNING *",
    )
    .get(Date.now() + 300000, Date.now())
  if (!r) return
  const workspace = String(r.workspace),
    lead = String(r.lead),
    alias = String(r.alias),
    { provider, headers } = connection(workspace),
    pm = provider === 'Postmark'
  async function get(path: string) {
    const res = await request(
      (pm ? 'https://api.postmarkapp.com' : 'https://api.resend.com') + path,
      { headers, redirect: 'error', signal: AbortSignal.timeout(12000) },
    )
    if (!res.ok) throw Error('Inbound provider returned ' + res.status)
    return res.json()
  }
  const outbound = await get(
    pm
      ? '/messages/outbound/' + encodeURIComponent(String(r.message)) + '/details'
      : '/emails/' + encodeURIComponent(String(r.message)),
  )
  const failed = pm
    ? outbound.MessageEvents?.some((v: { Type: string }) => v.Type === 'Bounced')
    : ['bounced', 'complained', 'suppressed'].includes(outbound.last_event)
  if (failed) {
    db.exec('BEGIN IMMEDIATE')
    try {
      suppress(workspace, lead, String(r.email), 'Delivery blocked')
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    return
  }
  const list = await get(
    pm
      ? '/messages/inbound?count=100&offset=0&mailboxhash=' +
          encodeURIComponent(alias.split('+')[1].split('@')[0])
      : '/emails/receiving?to=' + encodeURIComponent(alias),
  )
  for (const item of (pm ? list.InboundMessages : list.data) ?? []) {
    const event = pm ? item.MessageID : item.id
    if (
      typeof event !== 'string' ||
      db.prepare('SELECT 1 FROM outreach_reply WHERE workspace=? AND event=?').get(workspace, event)
    )
      continue
    const msg = await get(
      pm
        ? '/messages/inbound/' + encodeURIComponent(event) + '/details'
        : '/emails/receiving/' + encodeURIComponent(event),
    )
    const from = String(pm ? msg.FromFull?.Email : msg.from)
      .replace(/^.*<([^>]+)>$/, '$1')
      .toLowerCase()
    const recipients: string[] = pm
      ? [msg.OriginalRecipient, ...(msg.ToFull ?? []).map((v: { Email: string }) => v.Email)]
      : (msg.to ?? [])
    if (
      from !== String(r.email).toLowerCase() ||
      !recipients.some((a) => a?.toLowerCase() === alias.toLowerCase())
    )
      continue
    const h = pm
      ? Object.fromEntries(
          (msg.Headers ?? []).map((v: { Name: string; Value: string }) => [
            v.Name.toLowerCase(),
            v.Value,
          ]),
        )
      : (msg.headers ?? {})
    const subject = String(pm ? msg.Subject : msg.subject)
    if (
      (h['auto-submitted'] && h['auto-submitted'] !== 'no') ||
      /out of (the )?office|automatic reply|auto.?reply/i.test(subject)
    )
      continue
    const body = String((pm ? msg.StrippedTextReply || msg.TextBody : msg.text) || '')
      .split(/\n(?:>|On .+wrote:|From:|-----Original Message)/i)[0]
      .trim()
      .slice(0, 2000)
    const positive =
      /\b(pricing|quotation|quote|book a call|schedule a call|send (?:me |us )?(?:the )?(?:details|rates)|interested)\b/i
    const quote = body.split(/(?<=[.!?])\s+|\n/).find((s) => positive.test(s)) || body || subject
    const interest =
      !!body &&
      positive.test(quote) &&
      !/(not interested|no thanks|unsubscribe|no longer|do not contact|don't contact)/i.test(body)
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('INSERT OR IGNORE INTO outreach_reply VALUES(?,?,?,?,?)').run(
        workspace,
        lead,
        event,
        quote.slice(0, 500),
        Number(interest),
      )
      if (
        /\b(unsubscribe|remove me|do not (?:contact|email)|don't (?:contact|email)|stop (?:contacting|emailing))\b/i.test(
          body,
        )
      )
        suppress(workspace, lead, String(r.email), 'Opted out')
      stage(workspace, lead, 'Replied')
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  db.prepare('UPDATE outreach_mail SET checked=? WHERE workspace=? AND lead=?').run(
    Date.now(),
    workspace,
    lead,
  )
}
export function outreachRoutes(app: FastifyInstance) {
  app.get('/api/outreach', (req, reply) => {
    const w = workspaceId(req, reply)
    return {
      settings: db.prepare('SELECT sender,inbound FROM outreach_settings WHERE workspace=?').get(w),
      messages: db.prepare('SELECT lead,status FROM outreach_mail WHERE workspace=?').all(w),
      replies: db
        .prepare(
          'SELECT lead,quote,interest,email,event FROM outreach_reply JOIN outreach_mail USING(workspace,lead) WHERE workspace=? ORDER BY outreach_reply.rowid DESC',
        )
        .all(w),
    }
  })
  app.post('/api/outreach/settings', (req, reply) => {
    const w = workspaceId(req, reply),
      { sender, inbound } = (req.body ?? {}) as Record<string, unknown>
    if (
      typeof sender !== 'string' ||
      typeof inbound !== 'string' ||
      !mailbox.test(sender) ||
      !mailbox.test(inbound) ||
      inbound.split('@')[0].length > 39
    )
      return reply.code(400).send({
        message:
          'Use a verified sender and a provider receiving address with room for a reply tag.',
      })
    db.prepare('INSERT OR REPLACE INTO outreach_settings VALUES(?,?,?)').run(w, sender, inbound)
    return { sender, inbound }
  })
  app.post('/api/outreach/reconcile', async (req, reply) => {
    const w = workspaceId(req, reply),
      { leadId, messageId } = (req.body ?? {}) as Record<string, unknown>
    if (
      typeof leadId !== 'string' ||
      typeof messageId !== 'string' ||
      !/^[-a-zA-Z0-9]{1,100}$/.test(messageId)
    )
      return reply.code(400).send({ message: 'Enter the provider message ID.' })
    try {
      await reconcile(w, leadId, messageId)
      return { accepted: true }
    } catch (e) {
      return reply
        .code(409)
        .send({ message: e instanceof Error ? e.message : 'Could not confirm delivery.' })
    }
  })
  app.post('/api/outreach/send', async (req, reply) => {
    const w = workspaceId(req, reply),
      { leadId } = (req.body ?? {}) as { leadId?: string }
    if (typeof leadId !== 'string') return reply.code(400).send({ message: 'Select a draft.' })
    try {
      await sendApproved(w, leadId)
      return { accepted: true }
    } catch (e) {
      return reply
        .code(409)
        .send({ message: e instanceof Error ? e.message : 'Check the provider dashboard.' })
    }
  })
  const timer = setInterval(() => {
    void syncReply().catch((e) => app.log.error(e))
  }, 30000)
  timer.unref()
  app.addHook('onClose', async () => clearInterval(timer))
}
