import type { ComponentId } from '@shared/components'
import componentsJson from './components.json'

/**
 * What Backlot downloads on first run, and how to verify it.
 *
 * ## Why every entry must carry a pinned sha256
 *
 * These are executables fetched over the network and then run on the user's
 * machine with their privileges. TLS proves you reached the host; it does not
 * prove the file is the one that was reviewed. A pinned digest does.
 *
 * `sha256: null` means "not pinned yet", and `install` REFUSES it. That is
 * deliberate: a downloader that falls back to "well, HTTPS is probably fine" is
 * security theatre, and the failure mode is a trojaned ffmpeg.exe running
 * inside a client's studio.
 *
 * Pins are produced by `npm run pin:components`, which downloads each file,
 * records its digest, and rewrites `pins.json`. Run it when bumping a version,
 * review the diff, and commit it. See scripts/pin-components.mjs.
 *
 * ## Why yt-dlp is special
 *
 * Extractors rot constantly — a platform changes its player and downloads break
 * within days. Pinning it to an app release would mean the app is broken until
 * the next app release. So it is pinned like everything else for the integrity
 * guarantee, but Phase 2 adds a separate, user-visible updater that re-pins
 * from the release feed. The pin is a floor, not a ceiling.
 */

export type ArchiveKind = 'zip' | 'raw'

export interface ComponentSpec {
  id: ComponentId
  name: string
  purpose: string
  required: boolean
  /** Rough size for the wizard's "this will download about X" line. */
  approxBytes: number

  /**
   * Pinned version. For GitHub-hosted tools this is resolved by the pin script
   * from the release feed, so it is a concrete tag rather than "latest".
   */
  version: string
  /**
   * Download URL, may contain {version}. For GitHub components this is only a
   * fallback for display: the pin script takes the real URL from the release's
   * asset list, because guessing asset filenames is how you get a 404 on a
   * publisher's next release.
   */
  urlTemplate: string
  /** Set for tools whose version the pin script resolves from GitHub releases. */
  githubRepo?: string
  /**
   * Which release to pin, when a repo publishes more than one kind. Without it
   * the newest release wins.
   */
  tagPattern?: string
  /** Which asset within that release. Matched against the asset filename. */
  assetPattern?: string

  archive: ArchiveKind
  /**
   * Zips from some publishers wrap everything in a single top-level folder
   * (ffmpeg-7.1-essentials_build/). Strip it so the layout is predictable.
   */
  stripRoot: boolean
  /** Path to the executable, relative to the component's install directory. */
  executable: string
  /** Argument that makes the executable print its version, for a self-test. */
  versionArg: string
}

/**
 * Loaded from components.json rather than declared here.
 *
 * Both this file and scripts/pin-components.mjs need these specs. The script
 * used to scrape them out of this file's source with a regex, which arrived
 * double-escaped — so `^yt-dlp\.exe$` became a pattern matching a literal
 * backslash and failed to match an asset list that plainly contained
 * yt-dlp.exe. One shared JSON file removes that whole class of bug.
 *
 * ## Why gallery-dl is not here
 *
 * Pinterest and Dribbble downloading needs gallery-dl, and gallery-dl no
 * longer attaches a Windows binary to its GitHub releases — recent releases
 * carry zero assets. There is therefore nothing to pin. It arrives in Phase 2,
 * installed from a hash-pinned PyPI wheel into the embedded Python runtime,
 * which is where the hash-pinned requirements file for faster-whisper and the
 * rest has to live anyway. Pointing it at an unverifiable URL to keep the
 * feature list intact would defeat the purpose of this file.
 */
export const COMPONENTS: readonly ComponentSpec[] = (
  componentsJson as { components: ComponentSpec[] }
).components

export function specFor(id: ComponentId): ComponentSpec {
  const spec = COMPONENTS.find((c) => c.id === id)
  if (!spec) throw new Error(`Unknown component: ${id}`)
  return spec
}

export function resolveUrl(spec: ComponentSpec, version = spec.version): string {
  return spec.urlTemplate.replaceAll('{version}', version)
}

// ---------------------------------------------------------------------------
// Pins
// ---------------------------------------------------------------------------

export interface Pin {
  version: string
  sha256: string
  bytes: number
  /** When the pin was recorded, for auditing. */
  pinnedAt: string
  /** The exact URL the digest was taken from. */
  url: string
}

export type PinFile = Partial<Record<ComponentId, Pin>>

const SHA256_RE = /^[a-f0-9]{64}$/

/**
 * Validate a pin before trusting it.
 *
 * A malformed pin must be rejected rather than coerced: an empty or truncated
 * digest that compares loosely would silently disable verification, which is
 * the one failure this whole file exists to prevent.
 */
export function isValidPin(pin: unknown): pin is Pin {
  if (typeof pin !== 'object' || pin === null) return false
  const p = pin as Record<string, unknown>
  return (
    typeof p.version === 'string' &&
    p.version.length > 0 &&
    p.version !== 'unpinned' &&
    typeof p.sha256 === 'string' &&
    SHA256_RE.test(p.sha256) &&
    typeof p.bytes === 'number' &&
    Number.isFinite(p.bytes) &&
    p.bytes > 0 &&
    typeof p.url === 'string' &&
    p.url.startsWith('https://')
  )
}

/** Parse a pins.json payload, discarding anything that does not validate. */
export function parsePins(raw: unknown): PinFile {
  if (typeof raw !== 'object' || raw === null) return {}
  const out: PinFile = {}
  for (const spec of COMPONENTS) {
    const candidate = (raw as Record<string, unknown>)[spec.id]
    if (isValidPin(candidate)) out[spec.id] = candidate
  }
  return out
}
