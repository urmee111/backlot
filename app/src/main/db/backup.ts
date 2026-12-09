import type { Database } from 'better-sqlite3'
import { mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Backups.
 *
 * Two triggers: before every migration (non-negotiable — a half-applied schema
 * change with no backup is unrecoverable) and nightly while the app runs.
 * Seven rolling copies, oldest pruned.
 *
 * Uses better-sqlite3's `backup()`, which is SQLite's online backup API. A
 * plain file copy of a live WAL database can capture a torn state, because the
 * committed data may live in the -wal file rather than the main file.
 */

export const BACKUP_DIR_NAME = 'library.db-backup'
export const KEEP_BACKUPS = 7

function timestamp(now: Date): string {
  return now.toISOString().replace(/[:.]/g, '-').replace('Z', '')
}

export function backupDirFor(libraryRoot: string): string {
  return join(libraryRoot, BACKUP_DIR_NAME)
}

export interface BackupResult {
  path: string
  bytes: number
}

export async function createBackup(
  db: Database,
  libraryRoot: string,
  reason: 'migration' | 'nightly' | 'manual',
  now: Date = new Date()
): Promise<BackupResult> {
  const dir = backupDirFor(libraryRoot)
  mkdirSync(dir, { recursive: true })

  const path = join(dir, `library-${timestamp(now)}-${reason}.db`)
  await db.backup(path)

  pruneBackups(dir)
  return { path, bytes: statSync(path).size }
}

/**
 * Keep the newest KEEP_BACKUPS files.
 *
 * Sorted by filename rather than mtime: the timestamp is embedded and sorts
 * lexicographically, while mtime can be rewritten by sync tools or a system
 * clock change. (D12)
 */
export function pruneBackups(dir: string, keep: number = KEEP_BACKUPS): string[] {
  let entries: string[]
  try {
    entries = readdirSync(dir).filter((f) => f.startsWith('library-') && f.endsWith('.db'))
  } catch {
    return []
  }

  const doomed = entries.sort().reverse().slice(keep)
  const removed: string[] = []

  for (const name of doomed) {
    try {
      unlinkSync(join(dir, name))
      removed.push(name)
    } catch {
      // A locked or already-deleted backup must never break startup.
    }
  }

  return removed
}
