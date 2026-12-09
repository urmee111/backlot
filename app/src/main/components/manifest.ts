import type { ComponentId } from '@shared/components'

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

export const COMPONENTS: readonly ComponentSpec[] = [
  {
    id: 'ffmpeg',
    name: 'FFmpeg',
    purpose: 'Reads, trims and converts video. Nothing in Backlot works without it.',
    required: true,
    approxBytes: 85 * 1024 * 1024,
    version: 'unpinned',
    // BtbN publishes versioned GitHub releases that stay available. gyan.dev
    // was the first choice and had to be abandoned: it deletes older builds,
    // so any version-specific URL 404s within months and every pinned hash
    // goes stale.
    urlTemplate: 'https://github.com/BtbN/FFmpeg-Builds/releases/download/{version}/ffmpeg.zip',
    githubRepo: 'BtbN/FFmpeg-Builds',
    // Only the numbered releases; skip the rolling "latest" master builds.
    tagPattern: '^n\\d',
    // GPL static build: self-contained, so there are no shared libraries to
    // place on PATH and nothing to go missing on the user's machine.
    assetPattern: 'win64-gpl-\\d[\\d.]*\\.zip$',
    archive: 'zip',
    stripRoot: true,
    executable: 'bin/ffmpeg.exe',
    versionArg: '-version'
  },
  {
    id: 'ytdlp',
    name: 'yt-dlp',
    purpose: 'Downloads video from YouTube, Vimeo, Instagram and similar sites.',
    required: true,
    approxBytes: 18 * 1024 * 1024,
    version: 'unpinned',
    urlTemplate: 'https://github.com/yt-dlp/yt-dlp/releases/download/{version}/yt-dlp.exe',
    githubRepo: 'yt-dlp/yt-dlp',
    assetPattern: '^yt-dlp\\.exe$',
    archive: 'raw',
    stripRoot: false,
    executable: 'yt-dlp.exe',
    versionArg: '--version'
  },
  {
    id: 'gallerydl',
    name: 'gallery-dl',
    purpose: 'Downloads images and boards from Pinterest and Dribbble.',
    required: true,
    approxBytes: 14 * 1024 * 1024,
    version: 'unpinned',
    urlTemplate: 'https://github.com/mikf/gallery-dl/releases/download/{version}/gallery-dl.exe',
    githubRepo: 'mikf/gallery-dl',
    assetPattern: '^gallery-dl\\.exe$',
    archive: 'raw',
    stripRoot: false,
    executable: 'gallery-dl.exe',
    versionArg: '--version'
  },
  {
    id: 'python',
    name: 'Python runtime',
    purpose: 'Runs transcription and tagging on your machine, so nothing is uploaded.',
    required: false,
    approxBytes: 11 * 1024 * 1024,
    version: '3.12.8',
    urlTemplate: 'https://www.python.org/ftp/python/{version}/python-{version}-embed-amd64.zip',
    archive: 'zip',
    stripRoot: false,
    executable: 'python.exe',
    versionArg: '--version'
  }
] as const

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
