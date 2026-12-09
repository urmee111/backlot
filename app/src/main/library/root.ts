import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  unlinkSync,
  statfsSync,
  readdirSync,
  accessSync,
  constants
} from 'node:fs'
import { join, resolve, sep, dirname } from 'node:path'
import { hostname } from 'node:os'

/**
 * The library root: validating it, scaffolding it, and locking it.
 *
 * Most of this file is edge cases A5–A12. The cloud-sync check in particular is
 * the single most valuable 30 lines in Phase 1 — a library inside OneDrive
 * looks fine for a week and then quietly destroys the user's experience.
 */

export const LIBRARY_DIRS = [
  'Media/Instagram',
  'Media/YouTube',
  'Media/Pinterest',
  'Media/Dribbble',
  'Media/Vimeo',
  'Media/TikTok',
  'Media/Uploads',
  'Media/Recordings',
  'Media/Other',
  'Frames',
  'Derived/thumbs',
  'Derived/posters',
  'Derived/scenes',
  'Exports/GIFs',
  'Exports/Frames',
  'Exports/Scenes',
  'Stickers',
  '.cache',
  '.backlot/logs'
] as const

export const DB_FILENAME = 'library.db'
export const LOCK_FILENAME = '.backlot/lock'
export const VERSION_FILENAME = '.backlot/version.json'

/** 5 GB. Below this the first-run component download cannot complete. (A12) */
export const MIN_FREE_BYTES = 5 * 1024 * 1024 * 1024
/** Below this we pause every job lane rather than fail mid-write. (B16) */
export const LOW_DISK_BYTES = 2 * 1024 * 1024 * 1024

// ---------------------------------------------------------------------------
// Cloud sync detection (A6)
// ---------------------------------------------------------------------------

export type CloudProvider = 'OneDrive' | 'Dropbox' | 'Google Drive' | 'iCloud' | 'Box'

/**
 * Is this path inside a cloud-synced folder?
 *
 * Why it matters, concretely:
 *   - Files On Demand turns media into 0-byte placeholders. FFmpeg and
 *     faster-whisper then fail on files that look present in Explorer.
 *   - A 500 GB reference library silently consumes the user's cloud quota.
 *   - The sync client holds file locks mid-write, so downloads fail randomly.
 *   - SQLite over a sync folder risks corruption: the sync client can replace
 *     the .db file underneath an open WAL connection.
 *
 * Environment variables are checked first because they are authoritative, then
 * path segments as a fallback for folders the user redirected manually.
 */
export function detectCloudSync(path: string, env: NodeJS.ProcessEnv = process.env): CloudProvider | null {
  const target = resolve(path).toLowerCase()

  const envRoots: Array<[CloudProvider, string | undefined]> = [
    ['OneDrive', env.OneDrive],
    ['OneDrive', env.OneDriveConsumer],
    ['OneDrive', env.OneDriveCommercial]
  ]

  for (const [provider, root] of envRoots) {
    if (!root) continue
    const normalised = resolve(root).toLowerCase()
    if (target === normalised || target.startsWith(normalised + sep.toLowerCase())) return provider
  }

  const segments = target.split(/[\\/]+/)
  const markers: Array<[CloudProvider, RegExp]> = [
    ['OneDrive', /^onedrive(\s*-.*)?$/],
    ['Dropbox', /^dropbox(\s*\(.*\))?$/],
    ['Google Drive', /^(google ?drive|my drive|googledrive)$/],
    ['iCloud', /^(icloud ?drive|com~apple~clouddocs)$/],
    ['Box', /^box(\s*sync)?$/]
  ]

  for (const [provider, pattern] of markers) {
    if (segments.some((s) => pattern.test(s))) return provider
  }

  return null
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export interface RootValidation {
  ok: boolean
  /** Blocking problems. The user cannot continue. */
  errors: string[]
  /** Non-blocking. The user may continue after acknowledging. */
  warnings: string[]
  freeBytes: number | null
  cloudProvider: CloudProvider | null
}

/**
 * Walk up until a directory that actually exists.
 *
 * Needed because validation must not create anything: the candidate folder
 * usually does not exist yet, but its drive and parent do, and that is what
 * can be tested.
 */
export function nearestExistingAncestor(path: string): string | null {
  let current = resolve(path)
  for (;;) {
    if (existsSync(current)) return current
    const parent = dirname(current)
    // At a drive root or filesystem root, dirname returns the same path.
    if (parent === current) return null
    current = parent
  }
}

/**
 * Check a candidate library folder WITHOUT touching the filesystem.
 *
 * This used to `mkdirSync` the candidate in order to write a probe file, which
 * meant the wizard created a folder in the user's home directory just for
 * showing them a suggested path — before they had agreed to anything, and
 * leaving litter behind if they chose somewhere else. Validation is a question,
 * not an action: it now probes the nearest existing ancestor instead.
 */
export function validateLibraryRoot(path: string, env: NodeJS.ProcessEnv = process.env): RootValidation {
  const errors: string[] = []
  const warnings: string[] = []
  let freeBytes: number | null = null

  const base = nearestExistingAncestor(path)

  if (base === null) {
    errors.push(
      'That drive is not available. If it is an external disk, connect it and try again.'
    )
    return { ok: false, errors, warnings, freeBytes, cloudProvider: detectCloudSync(path, env) }
  }

  // A5: probe writability for real rather than trusting permission bits —
  // on Windows, ACLs and controlled-folder-access make the bits unreliable.
  // The probe goes in the nearest existing ancestor and is removed immediately.
  try {
    const probe = join(base, `.backlot-write-test-${process.pid}`)
    writeFileSync(probe, 'ok')
    unlinkSync(probe)
  } catch {
    errors.push(`Backlot cannot write to this folder. Choose another, or check its permissions.`)
  }

  // Picking a folder that already holds unrelated files is usually a mistake —
  // someone selecting their Documents root rather than a new folder inside it.
  if (existsSync(path) && !libraryExists(path)) {
    try {
      const entries = readdirSync(path).filter((e) => !e.startsWith('.'))
      if (entries.length > 0) {
        warnings.push(
          `This folder already contains ${entries.length} item${entries.length === 1 ? '' : 's'}. ` +
            `Backlot will add its own folders alongside them. Consider a new, empty folder instead.`
        )
      }
    } catch {
      // Unreadable directory listing is not worth blocking on.
    }
  }

  try {
    const stats = statfsSync(base)
    freeBytes = stats.bavail * stats.bsize
    if (freeBytes < MIN_FREE_BYTES) {
      errors.push(
        `Only ${formatBytes(freeBytes)} free here. Setup needs about 5 GB, and a ` +
          `reference library grows quickly. Choose a drive with more room.`
      )
    } else if (freeBytes < 50 * 1024 * 1024 * 1024) {
      warnings.push(`${formatBytes(freeBytes)} free. A video library will fill that quickly.`)
    }
  } catch {
    warnings.push('Backlot could not read the free space on this drive.')
  }

  const cloudProvider = detectCloudSync(path, env)
  if (cloudProvider) {
    warnings.push(
      `This folder is inside ${cloudProvider}. ${cloudProvider} can turn your videos ` +
        `into placeholder files that Backlot cannot read, upload your whole library ` +
        `to your cloud storage quota, and lock files while Backlot is writing them. ` +
        `Strongly consider a folder outside ${cloudProvider}.`
    )
  }

  // A8: UNC path.
  if (/^\\\\/.test(path)) {
    warnings.push(
      'This is a network location. Backlot will work, but it will be slower and ' +
        'the database will use a safer, slower journalling mode.'
    )
  }

  return { ok: errors.length === 0, errors, warnings, freeBytes, cloudProvider }
}

export function isNetworkPath(path: string): boolean {
  return /^\\\\/.test(path)
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let i = 0
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024
    i += 1
  }
  return `${value < 10 && i > 0 ? value.toFixed(1) : Math.round(value)} ${units[i]}`
}

// ---------------------------------------------------------------------------
// Scaffolding
// ---------------------------------------------------------------------------

export function scaffoldLibrary(root: string): string[] {
  const created: string[] = []
  for (const dir of LIBRARY_DIRS) {
    const full = join(root, ...dir.split('/'))
    if (!existsSync(full)) {
      mkdirSync(full, { recursive: true })
      created.push(dir)
    }
  }

  const versionFile = join(root, ...VERSION_FILENAME.split('/'))
  if (!existsSync(versionFile)) {
    writeFileSync(
      versionFile,
      JSON.stringify({ createdAt: new Date().toISOString(), app: 'Backlot' }, null, 2)
    )
  }

  return created
}

export function databasePath(root: string): string {
  return join(root, DB_FILENAME)
}

export function libraryExists(root: string): boolean {
  return existsSync(databasePath(root))
}

// ---------------------------------------------------------------------------
// Per-library lock (A11)
// ---------------------------------------------------------------------------

export interface LockInfo {
  pid: number
  host: string
  startedAt: string
}

export type LockResult =
  | { acquired: true; stolenFrom?: LockInfo }
  | { acquired: false; heldBy: LockInfo }

/**
 * Electron's single-instance lock stops two windows of the same install. It
 * does not stop two *installs*, or a portable copy, pointing at one library
 * folder — which would mean two processes writing one SQLite file.
 *
 * A stale lock from a crashed process is detected and taken over: `kill(pid, 0)`
 * tests existence without signalling. Only valid on this host, so a lock from a
 * different machine (network share) is never stolen.
 */
export function acquireLibraryLock(root: string): LockResult {
  const file = join(root, ...LOCK_FILENAME.split('/'))
  mkdirSync(join(root, '.backlot'), { recursive: true })

  if (existsSync(file)) {
    let held: LockInfo | null = null
    try {
      held = JSON.parse(readFileSync(file, 'utf8')) as LockInfo
    } catch {
      held = null // Unreadable lock is treated as stale.
    }

    if (held) {
      // A lock written by another machine cannot be checked for liveness:
      // process ids are meaningless across hosts. Refuse rather than risk two
      // processes writing one SQLite file over a network share.
      if (held.host !== hostname()) return { acquired: false, heldBy: held }

      if (isProcessAlive(held.pid)) return { acquired: false, heldBy: held }

      // Stale lock from a crashed instance on this machine. Safe to take over.
      writeLock(file)
      return { acquired: true, stolenFrom: held }
    }

    // The lock file was unreadable, so there is nothing to honour.
    writeLock(file)
    return { acquired: true }
  }

  writeLock(file)
  return { acquired: true }
}

function writeLock(file: string): LockInfo {
  const info: LockInfo = {
    pid: process.pid,
    host: hostname(),
    startedAt: new Date().toISOString()
  }
  writeFileSync(file, JSON.stringify(info, null, 2))
  return info
}

export function releaseLibraryLock(root: string): void {
  const file = join(root, ...LOCK_FILENAME.split('/'))
  try {
    const held = JSON.parse(readFileSync(file, 'utf8')) as LockInfo
    // Only release our own lock — never another process's.
    if (held.pid === process.pid && held.host === hostname()) unlinkSync(file)
  } catch {
    // Nothing to release.
  }
}

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    // EPERM means it exists but belongs to another user — still alive.
    return (err as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export function canWrite(path: string): boolean {
  try {
    accessSync(path, constants.W_OK)
    return true
  } catch {
    return false
  }
}
