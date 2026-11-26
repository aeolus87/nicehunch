import { DatabaseSync } from 'node:sqlite'
import type { WorkspaceState } from './user.model.js'
const db = new DatabaseSync(process.env.BRIEFAVANE_DB ?? 'briefavane-preview.sqlite')
db.exec(
  'PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS workspaces (id TEXT PRIMARY KEY, data TEXT NOT NULL, touched INTEGER NOT NULL)',
)
export function getWorkspace(id: string): WorkspaceState {
  const record = db.prepare('SELECT data FROM workspaces WHERE id = ?').get(id)
  return record
    ? (JSON.parse(String(record.data)) as WorkspaceState)
    : { searches: [], leads: [], watchlists: [] }
}
export function saveWorkspace(id: string, state: WorkspaceState) {
  db.prepare(
    'INSERT INTO workspaces (id,data,touched) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,touched=excluded.touched',
  ).run(id, JSON.stringify(state), Date.now())
}

db.exec(
  'CREATE TABLE IF NOT EXISTS grants (workspace TEXT NOT NULL, client TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, created TEXT NOT NULL, PRIMARY KEY(workspace,client))',
)
export function createGrant(workspace: string, client: string, tokenHash: string) {
  db.prepare(
    'INSERT INTO grants VALUES (?,?,?,?) ON CONFLICT(workspace,client) DO UPDATE SET token_hash=excluded.token_hash,created=excluded.created',
  ).run(workspace, client, tokenHash, new Date().toISOString())
}
export function listGrants(workspace: string) {
  return db.prepare('SELECT client,created FROM grants WHERE workspace=?').all(workspace)
}
export function lookupGrant(tokenHash: string) {
  const row = db
    .prepare('SELECT workspace FROM grants WHERE token_hash=? AND created>?')
    .get(tokenHash, new Date(Date.now() - 7 * 86400000).toISOString())
  return row ? String(row.workspace) : undefined
}
export function revokeGrant(workspace: string, client: string) {
  db.prepare('DELETE FROM grants WHERE workspace=? AND client=?').run(workspace, client)
}

db.exec(
  'CREATE TABLE IF NOT EXISTS email_connections (workspace TEXT PRIMARY KEY, provider TEXT NOT NULL, credential BLOB NOT NULL)',
)
export function emailConnection(workspace: string) {
  const row = db.prepare('SELECT provider FROM email_connections WHERE workspace=?').get(workspace)
  return row ? String(row.provider) : null
}
export function storeEmailConnection(workspace: string, provider: string, credential: Buffer) {
  db.prepare(
    'INSERT INTO email_connections VALUES (?,?,?) ON CONFLICT(workspace) DO UPDATE SET provider=excluded.provider,credential=excluded.credential',
  ).run(workspace, provider, credential)
}
export function disconnectEmail(workspace: string) {
  db.prepare('DELETE FROM email_connections WHERE workspace=?').run(workspace)
}

// Scheduling and the shortlist commit share the same SQLite transaction.
export const workspaceDatabase = db
