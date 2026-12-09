import type { Database } from 'better-sqlite3'
import initial001 from './migrations/001_initial.sql?raw'

/**
 * Forward-only, versioned migrations.
 *
 * Rules, all of which exist because the alternative loses someone's library:
 *   1. Never edit a migration that has shipped. Add a new one.
 *   2. Every migration runs inside a transaction, so a failure leaves the
 *      database exactly as it was.
 *   3. The caller backs up before invoking this. See `db/backup.ts`.
 *   4. A database from a NEWER app version is refused, not "upgraded".
 *      Opening it read-write with an older schema is how you corrupt it. (A19)
 */

export interface Migration {
  version: number
  name: string
  sql: string
}

export const MIGRATIONS: Migration[] = [
  { version: 1, name: '001_initial', sql: initial001 }
]

export const LATEST_VERSION = MIGRATIONS.reduce((max, m) => Math.max(max, m.version), 0)

export class DatabaseTooNewError extends Error {
  constructor(
    readonly found: number,
    readonly supported: number
  ) {
    super(
      `This library was created by a newer version of Backlot (schema ${found}; ` +
        `this version understands up to ${supported}). Update Backlot to open it.`
    )
    this.name = 'DatabaseTooNewError'
  }
}

export function getSchemaVersion(db: Database): number {
  const row = db.pragma('user_version', { simple: true })
  return typeof row === 'number' ? row : 0
}

export function pendingMigrations(current: number): Migration[] {
  return MIGRATIONS.filter((m) => m.version > current).sort((a, b) => a.version - b.version)
}

export interface MigrationResult {
  from: number
  to: number
  applied: string[]
}

/**
 * Bring the database up to LATEST_VERSION.
 *
 * Returns which migrations ran so the caller can log it and so tests can assert
 * that a second run is a no-op.
 */
export function migrate(db: Database): MigrationResult {
  const from = getSchemaVersion(db)

  if (from > LATEST_VERSION) throw new DatabaseTooNewError(from, LATEST_VERSION)

  const pending = pendingMigrations(from)
  if (pending.length === 0) return { from, to: from, applied: [] }

  const applied: string[] = []

  // One transaction per migration rather than one for all of them: a failure in
  // 003 should not roll back a successful 002, or a long upgrade chain becomes
  // all-or-nothing on a machine that may be low on disk.
  for (const migration of pending) {
    const run = db.transaction(() => {
      db.exec(migration.sql)
      // Set the version inside the same transaction as the schema change, so
      // the two can never disagree. PRAGMA does not accept a bound parameter,
      // and the value is an integer from our own constant list, not user input.
      db.pragma(`user_version = ${migration.version}`)
    })

    try {
      run()
      applied.push(migration.name)
    } catch (cause) {
      throw new Error(
        `Migration ${migration.name} failed and was rolled back. ` +
          `The library is still at schema ${getSchemaVersion(db)}.`,
        { cause }
      )
    }
  }

  return { from, to: getSchemaVersion(db), applied }
}
