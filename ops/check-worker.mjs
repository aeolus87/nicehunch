import { DatabaseSync } from 'node:sqlite'
import { stat } from 'node:fs/promises'
const [path, backup] = process.argv.slice(2)
if (!path) throw Error('Usage: node ops/check-worker.mjs DB [LATEST_SNAPSHOT]')
const db = new DatabaseSync(path, { readOnly: true })
try {
  const now = Date.now(),
    cutoff = new Date(now - 90 * 60000).toISOString()
  const queries = {
    'Monday discovery': 'SELECT count(*) n FROM monday_watch WHERE enabled=1 AND due<?',
    'Directory discovery': "SELECT count(*) n FROM directory_watch WHERE due<>'' AND due<?",
    'Clinic verification':
      "SELECT count(*) n FROM clinic_retry r JOIN monday_watch w ON w.workspace=r.workspace WHERE w.enabled=1 AND r.due<>'' AND r.due<?",
    'Directory verification':
      "SELECT count(*) n FROM directory_retry r JOIN directory_watch w ON w.id=r.watch WHERE w.due<>'' AND r.due<>'' AND r.due<?",
    'Reply polling':
      "SELECT count(*) n FROM outreach_mail m JOIN email_connections c ON c.workspace=m.workspace AND c.provider=m.provider WHERE m.status='Accepted' AND m.checked<?",
  }
  let issues = 0
  for (const [job, query] of Object.entries(queries)) {
    const n = db.prepare(query).get(job === 'Reply polling' ? now - 90 * 60000 : cutoff).n
    if (n) {
      console.error(job + ' overdue: ' + n)
      issues += Number(n)
    }
  }
  if (backup && now - (await stat(backup)).mtimeMs > 26 * 3600000) {
    console.error('Backup is over 26 hours old.')
    issues++
  }
  if (issues) process.exitCode = 1
  else console.log('Worker backlog and supplied backup age passed.')
} finally {
  db.close()
}
