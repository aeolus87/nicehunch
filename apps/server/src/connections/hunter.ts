import { createDecipheriv, hkdfSync } from 'node:crypto'
import { workspaceDatabase as db } from '../users/user.repository.js'

db.exec(
  'CREATE TABLE IF NOT EXISTS research_email_connections (workspace TEXT PRIMARY KEY, credential BLOB NOT NULL)',
)

export function hunterConnection(workspace: string) {
  return db
    .prepare('SELECT credential FROM research_email_connections WHERE workspace=?')
    .get(workspace)
}

export function hunterKeyFor(workspace: string, secret: string) {
  return Buffer.from(
    hkdfSync('sha256', secret, workspace, 'nicehunch/research-email/hunter/v1', 32),
  )
}

export function readHunterKey(workspace: string) {
  const secret = process.env.BRIEFAVANE_SESSION_KEY
  const connection = hunterConnection(workspace)
  if (!secret || !connection) return undefined
  const bytes = Buffer.from(connection.credential as Uint8Array)
  const decipher = createDecipheriv(
    'aes-256-gcm',
    hunterKeyFor(workspace, secret),
    bytes.subarray(0, 12),
  )
  decipher.setAuthTag(bytes.subarray(12, 28))
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')
}
