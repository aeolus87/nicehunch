// Use SQLite's online backup API so committed WAL pages are included.
import { DatabaseSync, backup } from 'node:sqlite'
import { open, link, unlink } from 'node:fs/promises'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'

const [source, destination] = process.argv.slice(2)
if (!source || !destination || resolve(source) === resolve(destination))
  throw Error('Usage: node ops/snapshot.mjs SOURCE_DB NEW_SNAPSHOT')
const temp = resolve(destination) + '.' + randomUUID() + '.partial'
const live = new DatabaseSync(source, { readOnly: true })
const file = await open(temp, 'wx', 0o600)
await file.close()
try {
  await backup(live, temp)
  const copy = new DatabaseSync(temp, { readOnly: true })
  try {
    if (copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok')
      throw Error('Backup integrity check failed')
    if (!copy.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='workspaces'").get())
      throw Error('Missing workspace table')
  } finally {
    copy.close()
  }
  await link(temp, resolve(destination))
  console.log('Verified snapshot created.')
} finally {
  live.close()
  await unlink(temp)
}
