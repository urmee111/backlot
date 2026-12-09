import Database from 'better-sqlite3'
import type { Database as Db } from 'better-sqlite3'
import { dirname } from 'node:path'
import { mkdirSync, existsSync } from 'node:fs'
import { migrate, getSchemaVersion, pendingMigrations, LATEST_VERSION, DatabaseTooNewError } from './migrate'

export { DatabaseTooNewError, LATEST_VERSION }

export class IntegrityError extends Error {
  constructor(readonly details: string) {
    super(`The library database is damaged: ${details}`)
    this.name = 'IntegrityError'
  }
}

export interface OpenOptions {
  /**
   * WAL is unsafe over SMB/UNC: the shared-memory file it needs is not reliably
   * supported, and a crash can corrupt the database. Fall back to DELETE
   * journalling, which is slower but correct. (A8)
   */
  networkShare?: boolean
  /** Skip the integrity check. Only for tests and for freshly created files. */
  skipIntegrityCheck?: boolean
  readonly?: boolean
}

/**
 * Apply connection PRAGMAs.
 *
 * These are per-connection, not stored in the file, so they must be reapplied
 * every time. `foreign_keys` in particular is OFF by default in SQLite — every
 * ON DELETE CASCADE in the schema is inert without this line.
 */
export function applyPragmas(db: Db, opts: OpenOptions = {}): void {
  // Must be set outside a transaction, and before anything else touches data.
  db.pragma('foreign_keys = ON')
  db.pragma(`journal_mode = ${opts.networkShare ? 'DELETE' : 'WAL'}`)
  // NORMAL is safe with WAL: a crash can lose the last transaction but cannot
  // corrupt the file. FULL costs an fsync per commit, which is far too slow
  // when the analysis pipeline is writing progress rows.
  db.pragma('synchronous = NORMAL')
  // The Python sidecar never writes, but the scheduler and the UI both do.
  db.pragma('busy_timeout = 5000')
  db.pragma('temp_store = MEMORY')
  db.pragma('mmap_size = 268435456')
  db.pragma('cache_size = -16000')
}

/** Returns null when healthy, or the failure detail when not. (D1) */
export function checkIntegrity(db: Db): string | null {
  // quick_check catches the damage that matters at startup and is dramatically
  // faster than integrity_check on a large library — which matters when this
  // runs on every launch.
  const rows = db.pragma('quick_check') as Array<{ quick_check: string }>
  const first = rows[0]?.quick_check
  return first === 'ok' ? null : (first ?? 'unknown failure')
}

export interface ConnectResult {
  db: Db
  /** Schema version as found on disk, BEFORE any migration. */
  schemaVersion: number
  /** True when the file did not exist before this call. */
  created: boolean
  /** True when migrations are outstanding, so the caller can back up first. */
  needsMigration: boolean
  journalMode: string
}

/**
 * Connect, verify, but do NOT migrate.
 *
 * Deliberately separate from migration so the caller can take a backup in
 * between — SQLite's online backup API needs an open connection, and backing
 * up after migrating would defeat the point.
 */
export function connectDatabase(file: string, opts: OpenOptions = {}): ConnectResult {
  mkdirSync(dirname(file), { recursive: true })
  const existed = existsSync(file)

  const db = new Database(file, { readonly: opts.readonly ?? false })

  try {
    applyPragmas(db, opts)

    if (!opts.skipIntegrityCheck && existed) {
      const problem = checkIntegrity(db)
      if (problem) throw new IntegrityError(problem)
    }

    const schemaVersion = getSchemaVersion(db)
    if (schemaVersion > LATEST_VERSION) throw new DatabaseTooNewError(schemaVersion, LATEST_VERSION)

    return {
      db,
      schemaVersion,
      created: !existed,
      needsMigration: pendingMigrations(schemaVersion).length > 0,
      journalMode: String(db.pragma('journal_mode', { simple: true }))
    }
  } catch (err) {
    if (db.open) db.close()
    throw err
  }
}

export interface OpenResult extends ConnectResult {
  applied: string[]
}

/** Connect and migrate in one step. Used by tests and by simple callers. */
export function openDatabase(file: string, opts: OpenOptions = {}): OpenResult {
  const conn = connectDatabase(file, opts)
  try {
    const result = migrate(conn.db)
    return { ...conn, schemaVersion: result.to, needsMigration: false, applied: result.applied }
  } catch (err) {
    if (conn.db.open) conn.db.close()
    throw err
  }
}

/** Checkpoint and close cleanly, so the -wal file does not grow forever. (D3) */
export function closeDatabase(db: Db): void {
  if (!db.open) return
  try {
    db.pragma('wal_checkpoint(TRUNCATE)')
  } catch {
    // Checkpointing is best-effort; never block shutdown on it.
  }
  db.close()
}
