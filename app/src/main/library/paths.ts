import { normalize, resolve, sep, posix } from 'node:path'
import { randomUUID } from 'node:crypto'

/**
 * Filename and path handling for Windows.
 *
 * This file exists because Windows filenames are a minefield and this app names
 * every file after a title it did not write. It covers edge cases B26–B34 in
 * EDGE-CASES.md, four of which are on the "ten that sink projects" list.
 *
 * Everything here is pure. That is deliberate: it is the most testable and most
 * dangerous logic in the app, so it has no I/O and a full unit-test suite.
 */

/** Characters Windows forbids in a filename, plus C0 control characters. */
const ILLEGAL = /[<>:"/\\|?*\u0000-\u001F\u007F]/g

/**
 * Bidirectional control characters. These are invisible, legal in a filename,
 * and can make a name render completely differently from what it is — the
 * classic "exploit.⁦txt⁩.exe" trick. Strip them. (B32)
 */
const BIDI = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g

/**
 * Reserved DOS device names. Windows refuses these as a file stem regardless of
 * extension, so "CON.mp4" cannot be created. Still true in 2026. (B28)
 */
const RESERVED = /^(CON|PRN|AUX|NUL|COM[0-9¹²³]|LPT[0-9¹²³])$/i

/** Max graphemes kept from a title. Keeps total path well under MAX_PATH. (B34) */
export const MAX_TITLE_GRAPHEMES = 80

const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/**
 * Truncate by grapheme cluster, not by code unit.
 *
 * `"নমস্কার".slice(0, 3)` splits a Bengali conjunct and `"👨‍👩‍👧".slice(0, 2)` splits a
 * ZWJ emoji sequence — both produce mojibake or a lone surrogate that some
 * filesystems reject. Intl.Segmenter is the only correct way to do this. (B30)
 */
export function truncateGraphemes(input: string, max: number): string {
  if (max <= 0) return ''
  let out = ''
  let count = 0
  for (const { segment } of graphemeSegmenter.segment(input)) {
    if (count >= max) break
    out += segment
    count += 1
  }
  return out
}

export function countGraphemes(input: string): number {
  let n = 0
  for (const _ of graphemeSegmenter.segment(input)) n += 1
  return n
}

/**
 * Turn an arbitrary platform title into a safe Windows filename stem.
 *
 * Returns the stem only — no extension, no uuid suffix. Use `buildFilename`
 * for a complete filename.
 */
export function sanitiseStem(title: string | null | undefined): string {
  if (typeof title !== 'string') return ''

  let s = title
    // 1. NFC first. Without it, "é" as e+◌́ and "é" as a single code point are
    //    different byte sequences for the same visible name, which breaks the
    //    database-to-disk match later. (A9)
    .normalize('NFC')
    .replace(BIDI, '')
    .replace(ILLEGAL, ' ')
    // Collapse all whitespace runs, including the newlines and tabs that turn
    // up in pasted Instagram captions.
    .replace(/\s+/g, ' ')
    .trim()

  // 2. Windows silently drops trailing dots and spaces: creating "name." gives
  //    you "name". The database would then hold a path that does not exist on
  //    disk. Strip them here so the two always agree. (B29)
  s = s.replace(/[. ]+$/g, '')

  // Leading dots make a hidden file on Unix and confuse Explorer; drop them.
  s = s.replace(/^\.+/, '')

  // 3. Truncate before the reserved check, so truncation cannot *create* a
  //    reserved name out of a longer one.
  s = truncateGraphemes(s, MAX_TITLE_GRAPHEMES).trim()
  s = s.replace(/[. ]+$/g, '')

  // 4. Reserved device names. Checked against the stem up to the first dot,
  //    because "NUL.something" is also refused.
  const firstSegment = s.split('.')[0] ?? ''
  if (RESERVED.test(firstSegment)) s = `_${s}`

  return s
}

/** A short, filesystem-safe id. Collision risk is negligible at library scale. */
export function shortId(): string {
  return randomUUID().replace(/-/g, '').slice(0, 8)
}

export interface BuildFilenameOptions {
  title: string | null | undefined
  /** Without a leading dot, e.g. "mp4". Sanitised defensively. */
  ext: string
  /** Supply for deterministic output in tests. */
  id?: string
  /** Used when the title sanitises away to nothing. (B26) */
  fallback?: string
}

/**
 * `<sanitised title>__<id8>.<ext>`
 *
 * The id suffix is not decoration. It guarantees uniqueness without a database
 * round trip, survives the user renaming the file in Explorer (we can still
 * find it), and the double underscore makes it easy for a human to skip. (B33)
 */
export function buildFilename({ title, ext, id, fallback }: BuildFilenameOptions): string {
  const stem = sanitiseStem(title) || sanitiseStem(fallback) || 'untitled'
  const safeExt = ext.replace(/^\.+/, '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'bin'
  return `${stem}__${id ?? shortId()}.${safeExt}`
}

/**
 * Media lives under `<source>/<year>/<month>/`.
 *
 * Not cosmetic: Explorer becomes unusable past roughly 10,000 files in one
 * folder, and the product promise is that users can open these folders
 * themselves. Always POSIX separators — paths are stored relative and
 * forward-slashed so a library folder stays portable across machines.
 */
export function mediaRelPath(
  sourceFolder: string,
  filename: string,
  when: Date = new Date()
): string {
  const year = String(when.getUTCFullYear())
  const month = String(when.getUTCMonth() + 1).padStart(2, '0')
  return posix.join(sanitiseStem(sourceFolder) || 'Other', year, month, filename)
}

/** Two-character shard for derived files, keyed off the item's id. */
export function derivedRelPath(kind: 'thumbs' | 'posters' | 'scenes', id: string, ext = 'webp'): string {
  const shard = (id.slice(0, 2) || '00').toLowerCase()
  return posix.join('Derived', kind, shard, `${id}.${ext}`)
}

/**
 * Is `candidate` inside `root`?
 *
 * Security-critical: the backlot:// protocol handler calls this before serving
 * any file. Without it, a crafted database row or an imported board file could
 * read anything the user can read. A plain `startsWith` is not enough —
 * "C:\lib-evil" starts with "C:\lib".
 */
export function isInsideRoot(root: string, candidate: string): boolean {
  const normalisedRoot = resolve(normalize(root))
  const normalisedCandidate = resolve(normalize(candidate))
  if (normalisedCandidate === normalisedRoot) return true
  const withSep = normalisedRoot.endsWith(sep) ? normalisedRoot : normalisedRoot + sep
  // Windows paths are case-insensitive; comparing raw would let "C:\LIB\..."
  // bypass a check against "C:\lib".
  return normalisedCandidate.toLowerCase().startsWith(withSep.toLowerCase())
}

/** Convert a stored relative path to an absolute one, refusing escapes. */
export function resolveInRoot(root: string, relPath: string): string | null {
  if (typeof relPath !== 'string' || relPath.length === 0) return null
  // Reject absolute paths and drive letters outright — a stored path must be
  // relative by construction, so anything else is corrupt or hostile.
  if (/^([a-zA-Z]:|[\\/])/.test(relPath)) return null
  const absolute = resolve(root, relPath)
  return isInsideRoot(root, absolute) ? absolute : null
}

/**
 * Windows MAX_PATH is 260 unless both the OS and the consuming program opt in
 * to long paths. We enable long paths in the app manifest, but third-party
 * tools the user drags files into frequently have not — so warn rather than
 * silently create something another program cannot open. (B34)
 */
export const MAX_PATH_WARN = 240

export function exceedsMaxPath(absolutePath: string): boolean {
  return absolutePath.length > MAX_PATH_WARN
}
