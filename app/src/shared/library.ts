/**
 * Library-related types shared by main and renderer.
 *
 * Types only — no Zod here. The schemas that validate IPC payloads live in
 * `main/validation.ts` so the renderer bundle never pays for them.
 */

export type Tier = 'minimal' | 'standard' | 'good' | 'strong'

export type CloudProvider = 'OneDrive' | 'Dropbox' | 'Google Drive' | 'iCloud' | 'Box'

export interface RootValidation {
  ok: boolean
  errors: string[]
  warnings: string[]
  freeBytes: number | null
  cloudProvider: CloudProvider | null
}

export interface GpuInfo {
  vendor: 'nvidia' | 'other' | 'none'
  name: string | null
  vramBytes: number | null
}

export interface HardwareProfile {
  totalRamBytes: number
  cpuCores: number
  cpuModel: string
  gpu: GpuInfo
  tier: Tier
}

export interface TierSummary {
  tier: Tier
  label: string
  summary: string
  whisperModel: string
  deepAnalysis: boolean
  /** True when this machine can actually run the tier. */
  available: boolean
}

/**
 * Why the library could not be opened.
 *
 * Each of these needs a different recovery path in the UI, which is why they
 * are a tagged set rather than a single error string:
 *   locked   -> another Backlot has this folder open
 *   too-new  -> the folder was made by a newer Backlot (A19)
 *   damaged  -> integrity check failed; offer restore from backup (D1)
 *   missing  -> the folder or drive is gone, e.g. an unplugged USB disk (A7)
 *   denied   -> no write permission (A5)
 */
export type LibraryErrorKind = 'locked' | 'too-new' | 'damaged' | 'missing' | 'denied' | 'unknown'

export type LibraryStatus =
  | { state: 'none' }
  | {
      state: 'open'
      root: string
      schemaVersion: number
      itemCount: number
      journalMode: string
    }
  | { state: 'error'; root: string; kind: LibraryErrorKind; message: string }

export interface LibraryStats {
  itemCount: number
  deletedCount: number
  tagCount: number
  collectionCount: number
  boardCount: number
  databaseBytes: number
  mediaBytes: number
  derivedBytes: number
  freeBytes: number | null
  backupCount: number
}

export interface WizardState {
  completed: boolean
  /** Null until the user picks a folder. */
  root: string | null
  tier: Tier | null
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let i = 0
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024
    i += 1
  }
  return `${value < 10 && i > 0 ? value.toFixed(1) : Math.round(value)} ${units[i]}`
}
