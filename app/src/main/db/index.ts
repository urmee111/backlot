import Database from 'better-sqlite3'
import type { Database as Db } from 'better-sqlite3'
import { dirname } from 'node:path'
import { mkdirSync } from 'node:fs'
import { migrate, getSchemaVersion, LATEST_VERSION, DatabaseTooNewError } from './migrate'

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

export interface OpenResult {
  db: Db
  schemaVersion: number
  applied: string[]
  /** True when the file did not exist and has just been created. */
  created: boolean
}

/**
 * Open (or create) a library database, verify it, and migrate it.
 *
 * The caller is responsible for backing up before this runs when the schema is
 * about to change — see `openLibrary` in `library/open.ts`, which wires the
 * two together in the right order.
 */
export function openDatabase(
  file: string,
  opts: OpenOptions = {},
  alreadyExists?: boolean
): OpenResult {
  mkdirSync(dirname(file), { recursive: true })

  const created = alreadyExists === undefined ? false : !alreadyExists
  const db = new Database(file, { readonly: opts.readonly ?? false })

  try {
    applyPragmas(db, opts)

    if (!opts.skipIntegrityCheck && !created) {
      const problem = checkIntegrity(db)
      if (problem) {
        db.close()
        throw new IntegrityError(problem)
      }
    }

    const before = getSchemaVersion(db)
    if (before > LATEST_VERSION) {
      db.close()
      throw new DatabaseTooNewError(before, LATEST_VERSION)
    }

    const result = migrate(db)
    return { db, schemaVersion: result.to, applied: result.applied, created }
  } catch (err) {
    if (db.open) db.close()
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
