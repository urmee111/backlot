import { createHash } from 'node:crypto'
import { createWriteStream, createReadStream } from 'node:fs'
import { mkdir, stat, unlink, rename } from 'node:fs/promises'
import { dirname } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'

/**
 * A resumable, verified file download.
 *
 * Three properties matter here, all of them learned the hard way on flaky
 * connections:
 *
 *  1. **Resumable.** An 85 MB download that restarts from zero on a dropped
 *     connection never finishes on a bad line. Progress goes to `<dest>.part`
 *     and a retry sends `Range: bytes=N-`.
 *  2. **Verified.** The digest is checked before the file is moved into place,
 *     so a truncated or tampered payload never becomes the live executable.
 *  3. **Atomic.** Callers only ever see a complete, verified file at `dest` —
 *     there is no window where a half-written binary looks installed.
 */

export class ChecksumMismatchError extends Error {
  constructor(
    readonly expected: string,
    readonly actual: string
  ) {
    super(
      `The downloaded file does not match its expected checksum. ` +
        `Expected ${expected.slice(0, 12)}…, got ${actual.slice(0, 12)}…. ` +
        `The download was discarded.`
    )
    this.name = 'ChecksumMismatchError'
  }
}

export class DownloadCancelledError extends Error {
  constructor() {
    super('The download was cancelled.')
    this.name = 'DownloadCancelledError'
  }
}

export interface DownloadProgress {
  receivedBytes: number
  totalBytes: number | null
  bytesPerSecond: number
}

export interface DownloadOptions {
  url: string
  /** Final path. The file only appears here once verified. */
  dest: string
  /** Lower-case hex sha256. Required — there is no unverified path. */
  sha256: string
  /** Expected size, used to detect a stale or oversized .part file. */
  expectedBytes?: number
  signal?: AbortSignal
  onProgress?: (progress: DownloadProgress) => void
  /** Throttle for onProgress, in milliseconds. */
  progressIntervalMs?: number
  fetchImpl?: typeof fetch
}

export interface DownloadResult {
  bytes: number
  sha256: string
  /** True when an existing .part file was continued rather than restarted. */
  resumed: boolean
}

/** Exponential moving average, so the rate shown does not jitter wildly. */
export function createRateMeter(alpha = 0.3): (bytes: number, atMs: number) => number {
  let lastBytes = 0
  let lastAt = 0
  let rate = 0
  // An explicit flag rather than `lastAt === 0`: zero is a legitimate timestamp
  // from any monotonic clock, and using it as a sentinel means the second
  // sample is also treated as the first, so the rate stays stuck at 0.
  let seeded = false
  return (bytes, atMs) => {
    if (!seeded) {
      seeded = true
      lastBytes = bytes
      lastAt = atMs
      return 0
    }
    const dt = (atMs - lastAt) / 1000
    if (dt <= 0) return rate
    const instant = (bytes - lastBytes) / dt
    rate = rate === 0 ? instant : alpha * instant + (1 - alpha) * rate
    lastBytes = bytes
    lastAt = atMs
    return Math.max(0, rate)
  }
}

async function sizeOf(path: string): Promise<number> {
  try {
    return (await stat(path)).size
  } catch {
    return 0
  }
}

export async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

/**
 * Decide where to start from.
 *
 * Exported and pure so the awkward cases can be tested directly: a .part file
 * that is already the full size (verify it rather than refetch), and one that
 * is somehow larger than expected (corrupt — discard it).
 */
export function resumeDecision(
  partBytes: number,
  expectedBytes: number | undefined
): 'start' | 'resume' | 'verify' | 'discard' {
  if (partBytes <= 0) return 'start'
  if (expectedBytes === undefined) return 'resume'
  if (partBytes > expectedBytes) return 'discard'
  if (partBytes === expectedBytes) return 'verify'
  return 'resume'
}

export async function downloadVerified(options: DownloadOptions): Promise<DownloadResult> {
  const {
    url,
    dest,
    sha256,
    expectedBytes,
    signal,
    onProgress,
    progressIntervalMs = 250,
    fetchImpl = fetch
  } = options

  if (!/^[a-f0-9]{64}$/.test(sha256)) {
    throw new Error('Refusing to download without a valid sha256 to verify against.')
  }

  const part = `${dest}.part`
  await mkdir(dirname(dest), { recursive: true })

  let offset = await sizeOf(part)
  const decision = resumeDecision(offset, expectedBytes)

  if (decision === 'discard' || decision === 'start') {
    if (offset > 0) await unlink(part).catch(() => undefined)
    offset = 0
  }

  // Already have all the bytes: verify instead of spending the bandwidth again.
  if (decision === 'verify') {
    const digest = await sha256File(part)
    if (digest === sha256) {
      await rename(part, dest)
      return { bytes: offset, sha256: digest, resumed: true }
    }
    await unlink(part).catch(() => undefined)
    offset = 0
  }

  const headers: Record<string, string> = {
    // Identify the client generically. No user or machine details.
    'User-Agent': 'Backlot',
    Accept: '*/*'
  }
  if (offset > 0) headers.Range = `bytes=${offset}-`

  const response = await fetchImpl(url, { headers, signal, redirect: 'follow' })

  if (signal?.aborted) throw new DownloadCancelledError()

  // The server does not have that range, which means our .part is wrong.
  if (response.status === 416) {
    await unlink(part).catch(() => undefined)
    throw new Error('The partial download was stale. Please try again.')
  }

  if (!response.ok) {
    throw new Error(`Download failed: ${response.status} ${response.statusText}`)
  }

  // Asked to resume but got a fresh 200: the server ignored Range, so the body
  // is the whole file and appending would corrupt it.
  const resuming = offset > 0 && response.status === 206
  if (offset > 0 && response.status === 200) {
    await unlink(part).catch(() => undefined)
    offset = 0
  }

  if (!response.body) throw new Error('The server returned an empty response.')

  const contentLength = Number(response.headers.get('content-length'))
  const totalBytes = Number.isFinite(contentLength) && contentLength > 0 ? contentLength + offset : (expectedBytes ?? null)

  let received = offset
  const meter = createRateMeter()
  let lastEmit = 0

  const sink = createWriteStream(part, resuming ? { flags: 'a' } : { flags: 'w' })
  const source = Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0])

  source.on('data', (chunk: Buffer) => {
    received += chunk.length
    const now = Date.now()
    const rate = meter(received, now)
    if (onProgress && now - lastEmit >= progressIntervalMs) {
      lastEmit = now
      onProgress({ receivedBytes: received, totalBytes, bytesPerSecond: rate })
    }
  })

  try {
    await pipeline(source, sink, { signal })
  } catch (err) {
    // Leave the .part file in place: that is the whole point of resuming. Only
    // a checksum failure justifies throwing the bytes away.
    if (signal?.aborted) throw new DownloadCancelledError()
    throw err
  }

  onProgress?.({ receivedBytes: received, totalBytes, bytesPerSecond: 0 })

  const digest = await sha256File(part)
  if (digest !== sha256) {
    // Deliberately destructive: a mismatched payload must never be retried
    // into place or left where a later resume could extend it.
    await unlink(part).catch(() => undefined)
    throw new ChecksumMismatchError(sha256, digest)
  }

  await rename(part, dest)
  return { bytes: received, sha256: digest, resumed: resuming }
}
