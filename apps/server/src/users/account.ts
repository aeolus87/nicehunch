import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { workspaceDatabase as db } from './user.repository.js'
import { session } from './user.services.js'

const derive = promisify(scrypt)
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const token = () => randomBytes(32).toString('base64url')
const month = 30 * 86400000
db.exec(`CREATE TABLE IF NOT EXISTS accounts (name TEXT PRIMARY KEY, workspace TEXT UNIQUE NOT NULL,salt TEXT NOT NULL,secret BLOB NOT NULL,recovery TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS account_sessions (hash TEXT PRIMARY KEY,workspace TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS account_session_workspace ON account_sessions(workspace);
CREATE TABLE IF NOT EXISTS account_attempts (bucket TEXT PRIMARY KEY,until INTEGER NOT NULL,tries INTEGER NOT NULL);`)
export const requiresAccount = () =>
  process.env.NODE_ENV === 'production' || process.env.BRIEFAVANE_REQUIRE_ACCOUNT === '1'
const cookieOptions = () =>
  '; HttpOnly; SameSite=Strict; Path=/' +
  (requiresAccount() || process.env.BRIEFAVANE_HTTPS === '1' ? '; Secure' : '')
function cookieToken(req: FastifyRequest) {
  return req.headers.cookie?.match(/(?:^|;\s*)bv_session=([\w-]{43})(?:;|$)/)?.[1]
}
export function accountFor(req: FastifyRequest) {
  const value = cookieToken(req)
  if (!value) return
  return db
    .prepare(
      'SELECT a.name,a.workspace FROM account_sessions s JOIN accounts a ON s.workspace=a.workspace WHERE s.hash=? AND s.expires>?',
    )
    .get(digest(value), Date.now())
}
export function claimed(workspace: string) {
  return !!db.prepare('SELECT 1 FROM accounts WHERE workspace=?').get(workspace)
}
function signIn(workspace: string, reply: FastifyReply) {
  const raw = token()
  db.prepare('DELETE FROM account_sessions WHERE expires<=?').run(Date.now())
  db.prepare('INSERT INTO account_sessions VALUES(?,?,?)').run(
    digest(raw),
    workspace,
    Date.now() + month,
  )
  reply.header('set-cookie', [
    'bv_session=' + raw + '; Max-Age=' + month / 1000 + cookieOptions(),
    'briefavane=; Max-Age=0' + cookieOptions(),
  ])
}
function attempt(key: string, limit: number) {
  const now = Date.now()
  db.prepare('DELETE FROM account_attempts WHERE until<=?').run(now)
  const row = db
    .prepare(
      'INSERT INTO account_attempts VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET tries=tries+1 RETURNING tries',
    )
    .get(digest(key), now + 900000)
  return Number(row?.tries) <= limit
}
function validSecret(s: unknown): s is string {
  return typeof s === 'string' && s.length >= 12 && s.length <= 256
}
export function accountRoutes(app: FastifyInstance) {
  app.get('/api/auth/me', (req, reply) => {
    const user = accountFor(req)
    // Establish a guest workspace before the browser starts parallel data requests.
    if (!user && !requiresAccount()) {
      const guest = session(req.headers.cookie)
      if (guest.fresh) reply.header('set-cookie', 'briefavane=' + guest.cookie + cookieOptions())
    }
    return {
      name: user?.name ?? null,
      required: requiresAccount(),
      invite: !!process.env.BRIEFAVANE_INVITE,
    }
  })
  app.post('/api/auth/:action', async (req, reply) => {
    const action = (req.params as { action: string }).action
    if (action === 'logout') {
      const old = cookieToken(req)
      if (old) db.prepare('DELETE FROM account_sessions WHERE hash=?').run(digest(old))
      reply.header('set-cookie', 'bv_session=; Max-Age=0' + cookieOptions())
      return { ok: true }
    }
    if (!['register', 'login', 'recover'].includes(action)) return reply.code(404).send()
    const b = (req.body ?? {}) as Record<string, unknown>,
      name = typeof b.name === 'string' ? b.name.trim().toLowerCase() : ''
    if (!/^[a-z0-9][a-z0-9_.-]{2,63}$/.test(name) || !validSecret(b.password))
      return reply
        .code(400)
        .send({ message: 'Use a 3–64 character username and a 12–256 character password.' })
    if (!attempt('ip:' + req.ip, 60) || !attempt(action + ':' + name, 12))
      return reply.code(429).send({ message: 'Too many attempts. Try again in 15 minutes.' })
    const existing = db.prepare('SELECT * FROM accounts WHERE name=?').get(name)
    if (action === 'login') {
      const actual = (await derive(
        b.password,
        String(existing?.salt ?? 'briefavane-login'),
        64,
      )) as Buffer
      if (!existing || !timingSafeEqual(actual, Buffer.from(existing.secret as Uint8Array)))
        return reply.code(401).send({ message: 'Check your username and password.' })
      // Recovery may have rotated the password during the async comparison.
      if (!db.prepare('SELECT 1 FROM accounts WHERE name=? AND salt=?').get(name, existing.salt))
        return reply.code(401).send({ message: 'Sign in again.' })
      signIn(String(existing.workspace), reply)
      return { ok: true }
    }
    if (
      action === 'register' &&
      process.env.BRIEFAVANE_INVITE &&
      (typeof b.invite !== 'string' ||
        !timingSafeEqual(
          Buffer.from(digest(b.invite)),
          Buffer.from(digest(process.env.BRIEFAVANE_INVITE)),
        ))
    )
      return reply.code(403).send({ message: 'A valid launch invite is required.' })
    if (action === 'register' && accountFor(req))
      return reply.code(409).send({ message: 'Sign out before creating another account.' })
    const recovery = token(),
      salt = token()
    if (
      action === 'recover' &&
      (typeof b.recovery !== 'string' || !existing || digest(b.recovery) !== existing.recovery)
    )
      return reply.code(400).send({ message: 'Check your username and recovery key.' })
    const hash = (await derive(b.password, salt, 64)) as Buffer
    db.exec('BEGIN IMMEDIATE')
    try {
      let workspace: string
      if (action === 'register') {
        const guest = session(req.headers.cookie)
        workspace = guest.fresh ? randomUUID() : guest.id
        if (claimed(workspace) || db.prepare('SELECT 1 FROM accounts WHERE name=?').get(name)) {
          db.exec('ROLLBACK')
          return reply.code(409).send({ message: 'Account or workspace already registered.' })
        }
        db.prepare('INSERT INTO accounts VALUES(?,?,?,?,?)').run(
          name,
          workspace,
          salt,
          hash,
          digest(recovery),
        )
      } else {
        workspace = String(existing!.workspace)
        if (
          !db
            .prepare('UPDATE accounts SET salt=?,secret=?,recovery=? WHERE name=? AND recovery=?')
            .run(salt, hash, digest(recovery), name, digest(String(b.recovery))).changes
        ) {
          db.exec('ROLLBACK')
          return reply.code(409).send({ message: 'Recovery key already used.' })
        }
        db.prepare('DELETE FROM account_sessions WHERE workspace=?').run(workspace)
      }
      signIn(workspace, reply)
      db.exec('COMMIT')
      return { recovery }
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  })
}
