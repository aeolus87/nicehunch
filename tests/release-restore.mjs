import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { fork, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
const dir = await mkdtemp(join(tmpdir(), 'briefavane-restore-')),
  key = randomBytes(32).toString('hex'),
  port = process.env.BRIEFAVANE_DRILL_PORT ?? '4199',
  base = 'http://127.0.0.1:' + port
let child
async function start(db) {
  child = fork('apps/server/dist/index.js', [], {
    silent: true,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      BRIEFAVANE_DB: db,
      BRIEFAVANE_SESSION_KEY: key,
      BRIEFAVANE_INVITE: 'drill',
      PORT: port,
    },
  })
  let ready = false
  child.stdout.on('data', (chunk) => {
    if (String(chunk).includes('Server listening')) ready = true
  })
  for (let i = 0; i < 100 && !ready; i++) {
    if (child.exitCode !== null) throw Error('Isolated server exited')
    await delay(50)
  }
  assert.ok(ready)
  assert.equal((await fetch(base + '/api/health')).status, 200)
}
async function stop() {
  if (child && child.exitCode === null && child.signalCode === null) {
    const ended = once(child, 'exit')
    child.kill('SIGTERM')
    await ended
  }
}
function request(path, method, body, cookie = '') {
  return fetch(base + '/api/' + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Briefavane': '1', cookie },
    body: body ? JSON.stringify(body) : undefined,
  })
}
const db = join(dir, 'source.sqlite'),
  copy = join(dir, 'restored.sqlite'),
  account = { name: 'pilot', password: 'synthetic restore passphrase', invite: 'drill' }
try {
  await start(db)
  assert.equal((await request('workspace', 'GET')).status, 401)
  const signup = await request('auth/register', 'POST', account)
  assert.equal(signup.status, 200)
  const cookie = signup.headers.getSetCookie()[0].split(';')[0]
  const result = await (
    await request('search', 'POST', { prompt: 'Cafés in Manchester' }, cookie)
  ).json()
  const saved = result.rows[0]
  assert.equal((await request('leads', 'POST', { ids: [saved.id] }, cookie)).status, 200)
  const create = await request(
    'directory-watches',
    'POST',
    { market: 'Melbourne', target: 'Plumbers', contact: 'Email and phone', weekly: true },
    cookie,
  )
  assert.equal(create.status, 200)
  const due = (await create.json())[0].due
  execFileSync(process.execPath, ['ops/snapshot.mjs', db, copy])
  await stop()
  await start(copy)
  const login = await request('auth/login', 'POST', account)
  assert.equal(login.status, 200)
  const newCookie = login.headers.getSetCookie()[0].split(';')[0]
  const leads = await (await request('leads', 'GET', null, newCookie)).json()
  assert.equal(leads[0].id, saved.id)
  assert.equal(leads[0].source, saved.source)
  assert.equal(
    (await (await request('directory-watches', 'GET', null, newCookie)).json())[0].due,
    due,
  )
  await stop()
  const monitor = () =>
    execFileSync(process.execPath, ['ops/check-worker.mjs', copy, db], { stdio: 'pipe' })
  monitor()
  const restored = new DatabaseSync(copy)
  try {
    restored.prepare('UPDATE directory_watch SET due=?').run(new Date(0).toISOString())
    assert.throws(
      monitor,
      (err) => err.status === 1 && err.stderr.includes('Directory discovery overdue: 1'),
    )
    restored.prepare("UPDATE directory_watch SET due=''").run()
    restored.exec("INSERT INTO email_connections VALUES('drill','Resend',X'00')")
    restored
      .prepare(
        "INSERT INTO outreach_mail(workspace,lead,provider,email,alias,status,poll,checked) VALUES('drill','test','Resend','test@example.invalid','test','Accepted',?,?)",
      )
      .run(Date.now() + 300000, Date.now() - 91 * 60000)
    assert.throws(
      monitor,
      (err) => err.status === 1 && err.stderr.includes('Reply polling overdue: 1'),
    )
    restored.prepare('UPDATE outreach_mail SET checked=?').run(Date.now())
    monitor()
  } finally {
    restored.close()
  }
  console.log('Overdue watchlist and unsuccessful reply polling alerts passed.')
  console.log(
    'Production auth, live SQLite backup, isolated restore, second sign-in, lead evidence and Monday schedule passed.',
  )
} finally {
  await stop()
  await rm(dir, { recursive: true, force: true })
}
