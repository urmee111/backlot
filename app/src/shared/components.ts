/**
 * The external tools Backlot needs, and the state of each on this machine.
 *
 * Types only, shared by main and renderer.
 */

/**
 * gallery-dl (Pinterest, Dribbble) is absent on purpose: it no longer ships a
 * Windows binary that can be checksum-pinned, so it arrives in Phase 2 from a
 * hash-pinned PyPI wheel. See the note in main/components/manifest.ts.
 */
export type ComponentId = 'python' | 'ffmpeg' | 'ytdlp'

export type ComponentState =
  | { status: 'missing' }
  | { status: 'queued' }
  | { status: 'downloading'; receivedBytes: number; totalBytes: number | null; bytesPerSecond: number }
  | { status: 'verifying' }
  | { status: 'installing' }
  | { status: 'ready'; version: string; installedAt: string }
  /** Blocked before any bytes were fetched, e.g. no pinned checksum. */
  | { status: 'blocked'; reason: string }
  | { status: 'failed'; reason: string; resumable: boolean }

export interface ComponentInfo {
  id: ComponentId
  /** Shown in the UI. */
  name: string
  /** One line on why Backlot needs it. */
  purpose: string
  version: string
  /** Approximate download size, for the wizard's estimate. */
  approxBytes: number
  /** False for tools only some features need. */
  required: boolean
  state: ComponentState
}

export interface ComponentsSnapshot {
  components: ComponentInfo[]
  /** True when every required component is ready. */
  readyToWork: boolean
  totalRemainingBytes: number
}

/** Progress push payload. One per component, throttled in main. */
export interface ComponentProgress {
  id: ComponentId
  state: ComponentState
}

export function isTerminal(state: ComponentState): boolean {
  return state.status === 'ready' || state.status === 'failed' || state.status === 'blocked'
}

export function isBusy(state: ComponentState): boolean {
  return (
    state.status === 'queued' ||
    state.status === 'downloading' ||
    state.status === 'verifying' ||
    state.status === 'installing'
  )
}

/** Fraction 0..1, or null when the server did not give a length. */
export function progressFraction(state: ComponentState): number | null {
  if (state.status === 'ready') return 1
  if (state.status !== 'downloading') return null
  if (state.totalBytes === null || state.totalBytes <= 0) return null
  return Math.min(1, state.receivedBytes / state.totalBytes)
}

export function formatRate(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return ''
  const mb = bytesPerSecond / (1024 * 1024)
  if (mb >= 1) return `${mb.toFixed(1)} MB/s`
  return `${Math.round(bytesPerSecond / 1024)} KB/s`
}

/** Seconds remaining, or null when it cannot be known. */
export function etaSeconds(state: ComponentState): number | null {
  if (state.status !== 'downloading') return null
  if (state.totalBytes === null || state.bytesPerSecond <= 0) return null
  const remaining = state.totalBytes - state.receivedBytes
  if (remaining <= 0) return 0
  return Math.round(remaining / state.bytesPerSecond)
}
