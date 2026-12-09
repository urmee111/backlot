import type { Database as Db } from 'better-sqlite3'
import { statSync, statfsSync, readdirSync, type Dirent } from 'node:fs'
import { join } from 'node:path'
import type { LibraryErrorKind, LibraryStats, LibraryStatus } from '@shared/library'
import {
  connectDatabase,
  closeDatabase,
  DatabaseTooNewError,
  IntegrityError
} from '../db'
import { migrate } from '../db/migrate'
import { createBackup, backupDirFor } from '../db/backup'
import {
  acquireLibraryLock,
  releaseLibraryLock,
  validateLibraryRoot,
  scaffoldLibrary,
  databasePath,
  isNetworkPath
} from './root'

/**
 * Opening a library, in the only order that is safe:
 *
 *   validate -> lock -> scaffold -> connect -> BACK UP -> migrate
 *
 * The backup sits between connect and migrate on purpose. SQLite's online
 * backup API needs an open connection, and a backup taken after migrating is
 * worthless for recovering from a bad migration.
 */

interface OpenLibrary {
  db: Db
  root: string
  schemaVersion: number
  journalMode: string
}

let current: OpenLibrary | null = null
let lastError: { root: string; kind: LibraryErrorKind; message: string } | null = null

export function getDb(): Db {
  if (!current) throw new Error('No library is open.')
  return current.db
}

export function getRoot(): string | null {
  return current?.root ?? null
}

export function isOpen(): boolean {
  return current !== null
}

export function getStatus(): LibraryStatus {
  if (current) {
    return {
      state: 'open',
      root: current.root,
      schemaVersion: current.schemaVersion,
      itemCount: countItems(current.db),
      journalMode: current.journalMode
    }
  }
  if (lastError) return { state: 'error', ...lastError }
  return { state: 'none' }
}

function countItems(db: Db): number {
  try {
    const row = db.prepare('SELECT COUNT(*) AS n FROM item WHERE deleted_at IS NULL').get() as {
      n: number
    }
    return row.n
  } catch {
    return 0
  }
}

/** Map a thrown error onto the recovery path the UI should offer. */
function classify(err: unknown): { kind: LibraryErrorKind; message: string } {
  if (err instanceof IntegrityError) {
    return { kind: 'damaged', message: err.message }
  }
  if (err instanceof DatabaseTooNewError) {
    return { kind: 'too-new', message: err.message }
  }

  const code = (err as NodeJS.ErrnoException | undefined)?.code
  if (code === 'ENOENT') {
    return {
      kind: 'missing',
      message:
        'That folder is not there any more. If the library is on an external drive, reconnect it and try again.'
    }
  }
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    return {
      kind: 'denied',
      message: 'Backlot does not have permission to write to that folder.'
    }
  }

  return {
    kind: 'unknown',
    message: err instanceof Error ? err.message : 'The library could not be opened.'
  }
}

export interface OpenOutcome {
  status: LibraryStatus
  /** Non-blocking notes to show the user, e.g. a cloud-sync warning. */
  warnings: string[]
  /** Set when a crashed instance's lock was taken over. */
  recoveredLock: boolean
  appliedMigrations: string[]
  backupPath: string | null
}

export async function openLibrary(path: string): Promise<OpenOutcome> {
  await closeLibrary()

  const warnings: string[] = []
  let recoveredLock = false
  let backupPath: string | null = null

  try {
    const validation = validateLibraryRoot(path)
    if (!validation.ok) {
      lastError = { root: path, kind: 'denied', message: validation.errors.join(' ') }
      return { status: getStatus(), warnings: validation.warnings, recoveredLock, appliedMigrations: [], backupPath }
    }
    warnings.push(...validation.warnings)

    const lock = acquireLibraryLock(path)
    if (!lock.acquired) {
      lastError = {
        root: path,
        kind: 'locked',
        message:
          `Another copy of Backlot (process ${lock.heldBy.pid}) has this library open. ` +
          `Close it and try again.`
      }
      return { status: getStatus(), warnings, recoveredLock, appliedMigrations: [], backupPath }
    }
    if (lock.stolenFrom) {
      recoveredLock = true
      warnings.push('Backlot did not shut down cleanly last time. The library has been reopened.')
    }

    scaffoldLibrary(path)

    const networkShare = isNetworkPath(path)
    const conn = connectDatabase(databasePath(path), { networkShare })

    try {
      // The backup that matters: before the schema changes, and only when there
      // is existing data to lose.
      if (conn.needsMigration && !conn.created) {
        const backup = await createBackup(conn.db, path, 'migration')
        backupPath = backup.path
      }

      const result = migrate(conn.db)

      current = {
        db: conn.db,
        root: path,
        schemaVersion: result.to,
        journalMode: conn.journalMode
      }
      lastError = null

      return { status: getStatus(), warnings, recoveredLock, appliedMigrations: result.applied, backupPath }
    } catch (err) {
      closeDatabase(conn.db)
      throw err
    }
  } catch (err) {
    releaseLibraryLock(path)
    lastError = { root: path, ...classify(err) }
    return { status: getStatus(), warnings, recoveredLock, appliedMigrations: [], backupPath }
  }
}

export async function closeLibrary(): Promise<LibraryStatus> {
  if (current) {
    const { db, root } = current
    current = null
    closeDatabase(db)
    releaseLibraryLock(root)
  }
  return getStatus()
}

export async function backupNow(): Promise<{ path: string; bytes: number }> {
  if (!current) throw new Error('No library is open.')
  return createBackup(current.db, current.root, 'manual')
}

// ---------------------------------------------------------------------------
// Stats
// ---------------------------------------------------------------------------

/**
 * Media size comes from the database (`item.file_size`) rather than a disk
 * walk: on a library with tens of thousands of files, walking is slow enough
 * to make the Settings screen feel broken. Derived files are walked because
 * they are not tracked individually, and that tree is far smaller.
 */
export function getStats(): LibraryStats | null {
  if (!current) return null
  const { db, root } = current

  const one = <T>(sql: string): T => db.prepare(sql).get() as T

  const items = one<{ n: number; bytes: number | null }>(
    'SELECT COUNT(*) AS n, SUM(file_size) AS bytes FROM item WHERE deleted_at IS NULL'
  )
  const deleted = one<{ n: number }>('SELECT COUNT(*) AS n FROM item WHERE deleted_at IS NOT NULL')
  const tags = one<{ n: number }>('SELECT COUNT(*) AS n FROM tag')
  const collections = one<{ n: number }>('SELECT COUNT(*) AS n FROM collection')
  const boards = one<{ n: number }>('SELECT COUNT(*) AS n FROM board')

  return {
    itemCount: items.n,
    deletedCount: deleted.n,
    tagCount: tags.n,
    collectionCount: collections.n,
    boardCount: boards.n,
    databaseBytes: fileSize(databasePath(root)) + fileSize(`${databasePath(root)}-wal`),
    mediaBytes: items.bytes ?? 0,
    derivedBytes: dirSize(join(root, 'Derived')),
    freeBytes: freeSpace(root),
    backupCount: countFiles(backupDirFor(root))
  }
}

function fileSize(path: string): number {
  try {
    return statSync(path).size
  } catch {
    return 0
  }
}

function countFiles(dir: string): number {
  try {
    return readdirSync(dir).filter((f) => f.endsWith('.db')).length
  } catch {
    return 0
  }
}

function freeSpace(path: string): number | null {
  try {
    const s = statfsSync(path)
    return s.bavail * s.bsize
  } catch {
    return null
  }
}

/** Depth-limited so a symlink loop or a pathological tree cannot hang the UI. */
function dirSize(dir: string, depth = 0): number {
  if (depth > 6) return 0
  let total = 0
  let entries: Dirent[]
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return 0
  }
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) total += dirSize(full, depth + 1)
    else if (entry.isFile()) total += fileSize(full)
  }
  return total
}
