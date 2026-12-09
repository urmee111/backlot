import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import {
  mkdtempSync,
  rmSync,
  existsSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
  readdirSync
} from 'node:fs'
import { tmpdir, hostname } from 'node:os'
import { join } from 'node:path'
import {
  detectCloudSync,
  isNetworkPath,
  formatBytes,
  scaffoldLibrary,
  acquireLibraryLock,
  releaseLibraryLock,
  isProcessAlive,
  libraryExists,
  databasePath,
  validateLibraryRoot,
  LIBRARY_DIRS,
  LOCK_FILENAME,
  type LockInfo
} from './root'

/**
 * Cloud-sync detection is the highest-value check in Phase 1, so it gets the
 * most tests: a library inside OneDrive looks fine for a week and then breaks
 * in ways that are very hard to diagnose from a bug report.
 */

describe('detectCloudSync — environment variables', () => {
  it('detects a path under the OneDrive env var', () => {
    const env = { OneDrive: 'C:\\Users\\me\\OneDrive' } as NodeJS.ProcessEnv
    expect(detectCloudSync('C:\\Users\\me\\OneDrive\\Documents\\Backlot', env)).toBe('OneDrive')
  })

  it('detects the OneDrive root itself', () => {
    const env = { OneDrive: 'C:\\Users\\me\\OneDrive' } as NodeJS.ProcessEnv
    expect(detectCloudSync('C:\\Users\\me\\OneDrive', env)).toBe('OneDrive')
  })

  it('detects a commercial OneDrive path', () => {
    const env = { OneDriveCommercial: 'C:\\Users\\me\\OneDrive - Acme' } as NodeJS.ProcessEnv
    expect(detectCloudSync('C:\\Users\\me\\OneDrive - Acme\\lib', env)).toBe('OneDrive')
  })

  it('does not false-positive on a same-prefix sibling', () => {
    const env = { OneDrive: 'C:\\Users\\me\\OneDrive' } as NodeJS.ProcessEnv
    expect(detectCloudSync('C:\\Users\\me\\OneDriveBackups\\lib', env)).toBeNull()
  })

  it('ignores an empty env var', () => {
    expect(detectCloudSync('C:\\Backlot', { OneDrive: '' } as NodeJS.ProcessEnv)).toBeNull()
  })
})

describe('detectCloudSync — path segments', () => {
  const noEnv = {} as NodeJS.ProcessEnv

  it.each([
    ['C:\\Users\\me\\OneDrive\\Backlot', 'OneDrive'],
    ['C:\\Users\\me\\OneDrive - Acme Corp\\Backlot', 'OneDrive'],
    ['C:\\Users\\me\\Dropbox\\Backlot', 'Dropbox'],
    ['C:\\Users\\me\\Dropbox (Personal)\\Backlot', 'Dropbox'],
    ['C:\\Users\\me\\Google Drive\\Backlot', 'Google Drive'],
    ['G:\\My Drive\\Backlot', 'Google Drive'],
    ['C:\\Users\\me\\iCloud Drive\\Backlot', 'iCloud'],
    ['C:\\Users\\me\\Box\\Backlot', 'Box']
  ])('flags %s as %s', (path, provider) => {
    expect(detectCloudSync(path, noEnv)).toBe(provider)
  })

  it.each([
    'C:\\Backlot',
    'D:\\Work\\References',
    'C:\\Users\\me\\Documents\\Backlot',
    'C:\\Users\\me\\Videos\\Backlot'
  ])('leaves %s alone', (path) => {
    expect(detectCloudSync(path, noEnv)).toBeNull()
  })

  it('is case-insensitive, as Windows paths are', () => {
    expect(detectCloudSync('C:\\Users\\me\\onedrive\\Backlot', noEnv)).toBe('OneDrive')
  })

  it('does not flag a folder merely mentioning a provider', () => {
    expect(detectCloudSync('C:\\Users\\me\\Dropbox Exports\\Backlot', noEnv)).toBeNull()
    expect(detectCloudSync('C:\\Users\\me\\My OneDrive Notes\\lib', noEnv)).toBeNull()
  })
})

describe('isNetworkPath', () => {
  it('detects a UNC path', () => {
    expect(isNetworkPath('\\\\server\\share\\Backlot')).toBe(true)
  })

  it.each(['C:\\Backlot', 'D:/lib', '/home/me/lib'])('does not flag %s', (p) => {
    expect(isNetworkPath(p)).toBe(false)
  })
})

describe('formatBytes', () => {
  it.each([
    [0, '0 B'],
    [512, '512 B'],
    [1024, '1.0 KB'],
    [1536, '1.5 KB'],
    [1024 * 1024, '1.0 MB'],
    [5 * 1024 * 1024 * 1024, '5.0 GB'],
    [500 * 1024 * 1024 * 1024, '500 GB']
  ])('formats %i as %s', (bytes, expected) => {
    expect(formatBytes(bytes)).toBe(expected)
  })

  it('returns a dash for nonsense', () => {
    expect(formatBytes(Number.NaN)).toBe('—')
    expect(formatBytes(-1)).toBe('—')
  })
})

// ---------------------------------------------------------------------------
// Filesystem-backed tests
// ---------------------------------------------------------------------------

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'backlot-test-'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('scaffoldLibrary', () => {
  it('creates the full folder tree', () => {
    const created = scaffoldLibrary(root)
    expect(created.length).toBe(LIBRARY_DIRS.length)
    for (const dir of LIBRARY_DIRS) {
      expect(existsSync(join(root, ...dir.split('/')))).toBe(true)
    }
  })

  it('is idempotent — a second run creates nothing', () => {
    scaffoldLibrary(root)
    expect(scaffoldLibrary(root)).toEqual([])
  })

  it('writes a version marker', () => {
    scaffoldLibrary(root)
    const marker = JSON.parse(readFileSync(join(root, '.backlot', 'version.json'), 'utf8')) as {
      app: string
    }
    expect(marker.app).toBe('Backlot')
  })

  it('reports no library until a database exists', () => {
    scaffoldLibrary(root)
    expect(libraryExists(root)).toBe(false)
    writeFileSync(databasePath(root), '')
    expect(libraryExists(root)).toBe(true)
  })
})

describe('library lock (A11)', () => {
  const lockPath = (): string => join(root, ...LOCK_FILENAME.split('/'))

  it('acquires a lock on a fresh folder', () => {
    const result = acquireLibraryLock(root)
    expect(result.acquired).toBe(true)
    expect(existsSync(lockPath())).toBe(true)
  })

  it('records this process in the lock', () => {
    acquireLibraryLock(root)
    const info = JSON.parse(readFileSync(lockPath(), 'utf8')) as LockInfo
    expect(info.pid).toBe(process.pid)
    expect(info.host).toBe(hostname())
  })

  it('refuses when a live process on this host holds it', () => {
    mkdirSync(join(root, '.backlot'), { recursive: true })
    const held: LockInfo = {
      pid: process.pid, // this very process is alive by definition
      host: hostname(),
      startedAt: new Date().toISOString()
    }
    writeFileSync(lockPath(), JSON.stringify(held))

    const result = acquireLibraryLock(root)
    expect(result.acquired).toBe(false)
    if (!result.acquired) expect(result.heldBy.pid).toBe(process.pid)
  })

  it('takes over a lock left by a dead process', () => {
    mkdirSync(join(root, '.backlot'), { recursive: true })
    // PID 2^22 is above Linux's default max and not a live Windows process.
    const stale: LockInfo = {
      pid: 4194303,
      host: hostname(),
      startedAt: '2020-01-01T00:00:00.000Z'
    }
    writeFileSync(lockPath(), JSON.stringify(stale))

    const result = acquireLibraryLock(root)
    expect(result.acquired).toBe(true)
    if (result.acquired) expect(result.stolenFrom?.pid).toBe(4194303)
  })

  it('takes over an unreadable lock', () => {
    mkdirSync(join(root, '.backlot'), { recursive: true })
    writeFileSync(lockPath(), 'not json at all')
    expect(acquireLibraryLock(root).acquired).toBe(true)
  })

  it('never steals a lock held by another machine', () => {
    mkdirSync(join(root, '.backlot'), { recursive: true })
    const remote: LockInfo = {
      // A pid that is definitely NOT alive locally, to prove the refusal comes
      // from the host mismatch rather than from a liveness check.
      pid: 4194303,
      host: `${hostname()}-someone-else`,
      startedAt: new Date().toISOString()
    }
    writeFileSync(lockPath(), JSON.stringify(remote))

    // Process ids mean nothing across machines, so liveness cannot be checked
    // and the lock must be honoured. Two writers on one SQLite file over a
    // network share is the corruption A11 exists to prevent.
    const result = acquireLibraryLock(root)
    expect(result.acquired).toBe(false)
    if (!result.acquired) expect(result.heldBy.host).toBe(remote.host)
  })

  it('releases only its own lock', () => {
    acquireLibraryLock(root)
    releaseLibraryLock(root)
    expect(existsSync(lockPath())).toBe(false)
  })

  it('leaves another process lock in place on release', () => {
    mkdirSync(join(root, '.backlot'), { recursive: true })
    writeFileSync(
      lockPath(),
      JSON.stringify({ pid: 4194303, host: hostname(), startedAt: 'x' } satisfies LockInfo)
    )
    releaseLibraryLock(root)
    expect(existsSync(lockPath())).toBe(true)
  })
})

describe('isProcessAlive', () => {
  it('reports this process as alive', () => {
    expect(isProcessAlive(process.pid)).toBe(true)
  })

  it.each([0, -1, 1.5, Number.NaN])('rejects invalid pid %p', (pid) => {
    expect(isProcessAlive(pid)).toBe(false)
  })

  it('reports an impossible pid as dead', () => {
    expect(isProcessAlive(4194303)).toBe(false)
  })
})

describe('validateLibraryRoot', () => {
  it('accepts a writable temp folder', () => {
    const result = validateLibraryRoot(root, {} as NodeJS.ProcessEnv)
    expect(result.ok).toBe(true)
    expect(result.errors).toEqual([])
  })

  it('creates the folder if it does not exist yet', () => {
    const nested = join(root, 'does', 'not', 'exist')
    const result = validateLibraryRoot(nested, {} as NodeJS.ProcessEnv)
    expect(existsSync(nested)).toBe(true)
    expect(result.ok).toBe(true)
  })

  it('leaves no write-probe file behind', () => {
    validateLibraryRoot(root, {} as NodeJS.ProcessEnv)
    const leftovers = readdirSync(root).filter((f) => f.includes('write-test'))
    expect(leftovers).toEqual([])
  })

  it('warns, but does not block, for a cloud-synced folder', () => {
    const synced = join(root, 'OneDrive', 'Backlot')
    const result = validateLibraryRoot(synced, {} as NodeJS.ProcessEnv)
    expect(result.cloudProvider).toBe('OneDrive')
    expect(result.warnings.some((w) => w.includes('OneDrive'))).toBe(true)
    // Crucially a warning, not an error: the user is allowed to insist.
    expect(result.ok).toBe(true)
  })
})
