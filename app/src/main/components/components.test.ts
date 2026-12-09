import { describe, it, expect } from 'vitest'
import { COMPONENTS, specFor, resolveUrl, isValidPin, parsePins } from './manifest'
import { resumeDecision, createRateMeter } from './download'
import { isSafeArchivePath, isInsideDir } from './install'
import {
  progressFraction,
  etaSeconds,
  formatRate,
  isBusy,
  isTerminal,
  type ComponentState
} from '@shared/components'

/**
 * The two groups that matter most here are the archive-path guard (zip slip,
 * which writes outside the install directory) and the pin validator (a
 * malformed digest that silently disables verification).
 */

describe('manifest', () => {
  it('has a unique id per component', () => {
    const ids = COMPONENTS.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('uses https for every download', () => {
    for (const spec of COMPONENTS) {
      expect(spec.urlTemplate.startsWith('https://')).toBe(true)
    }
  })

  it('marks the tools nothing works without as required', () => {
    expect(specFor('ffmpeg').required).toBe(true)
    expect(specFor('ytdlp').required).toBe(true)
  })

  it('substitutes the version into the url', () => {
    expect(resolveUrl(specFor('python'))).toBe(
      'https://www.python.org/ftp/python/3.12.8/python-3.12.8-embed-amd64.zip'
    )
  })

  /**
   * These three guard the bug that cost the most time in this phase: the
   * patterns were read through a regex-based source scrape and arrived
   * double-escaped, so every assetPattern matched a literal backslash and
   * nothing resolved. They now come from components.json, and these tests
   * assert the patterns work against real publisher filenames.
   */
  it('has patterns that compile as regexes', () => {
    for (const spec of COMPONENTS) {
      if (spec.assetPattern) expect(() => new RegExp(spec.assetPattern!)).not.toThrow()
      if (spec.tagPattern) expect(() => new RegExp(spec.tagPattern!)).not.toThrow()
    }
  })

  it('matches the real yt-dlp asset name and not its siblings', () => {
    const re = new RegExp(specFor('ytdlp').assetPattern!)
    expect(re.test('yt-dlp.exe')).toBe(true)
    expect(re.test('yt-dlp_arm64.exe')).toBe(false)
    expect(re.test('yt-dlp.tar.gz')).toBe(false)
    expect(re.test('SHA2-256SUMS')).toBe(false)
  })

  it('picks the static GPL FFmpeg build, not the shared one', () => {
    const spec = specFor('ffmpeg')
    const asset = new RegExp(spec.assetPattern!)
    // Real names taken from a BtbN autobuild release.
    expect(asset.test('ffmpeg-n8.1.4-6-gb017be31ff-win64-gpl-8.1.zip')).toBe(true)
    expect(asset.test('ffmpeg-n8.1.4-6-gb017be31ff-win64-gpl-shared-8.1.zip')).toBe(false)
    expect(asset.test('ffmpeg-N-129746-g840e827cc0-win64-gpl.zip')).toBe(false)
    expect(asset.test('ffmpeg-n8.1.4-6-gb017be31ff-winarm64-gpl-8.1.zip')).toBe(false)

    const tag = new RegExp(spec.tagPattern!)
    expect(tag.test('autobuild-2026-12-09-12-43')).toBe(true)
    // The rolling "latest" tag is a moving target and must not be pinned.
    expect(tag.test('latest')).toBe(false)
  })

  it('substitutes every occurrence, not just the first', () => {
    const url = resolveUrl(specFor('python'), '3.13.1')
    expect(url).not.toContain('{version}')
    expect(url.match(/3\.13\.1/g)?.length).toBe(2)
  })

  it('throws for an unknown component', () => {
    // @ts-expect-error deliberately invalid id
    expect(() => specFor('nonsense')).toThrow(/Unknown component/)
  })
})

describe('isValidPin', () => {
  const good = {
    version: '7.1',
    sha256: 'a'.repeat(64),
    bytes: 1234,
    url: 'https://example.com/x.zip',
    pinnedAt: '2026-12-10T00:00:00.000Z'
  }

  it('accepts a well-formed pin', () => {
    expect(isValidPin(good)).toBe(true)
  })

  it.each([
    ['a short digest', { ...good, sha256: 'abc' }],
    ['an empty digest', { ...good, sha256: '' }],
    ['an uppercase digest', { ...good, sha256: 'A'.repeat(64) }],
    ['a non-hex digest', { ...good, sha256: 'z'.repeat(64) }],
    ['a digest with whitespace', { ...good, sha256: ` ${'a'.repeat(63)}` }],
    ['zero bytes', { ...good, bytes: 0 }],
    ['negative bytes', { ...good, bytes: -1 }],
    ['non-numeric bytes', { ...good, bytes: '1234' }],
    ['a missing version', { ...good, version: '' }],
    ['the placeholder version', { ...good, version: 'unpinned' }],
    ['a plain-http url', { ...good, url: 'http://example.com/x.zip' }],
    ['no url', { ...good, url: undefined }],
    ['null', null],
    ['a string', 'nope'],
    ['an empty object', {}]
  ])('rejects %s', (_label, pin) => {
    expect(isValidPin(pin)).toBe(false)
  })
})

describe('parsePins', () => {
  it('keeps only valid entries', () => {
    const parsed = parsePins({
      ffmpeg: {
        version: '7.1',
        sha256: 'b'.repeat(64),
        bytes: 10,
        url: 'https://x/y.zip',
        pinnedAt: 'now'
      },
      ytdlp: { version: 'unpinned', sha256: 'oops', bytes: 0, url: 'ftp://x' }
    })
    expect(parsed.ffmpeg).toBeDefined()
    expect(parsed.ytdlp).toBeUndefined()
  })

  it('ignores unknown keys, including the comment field', () => {
    const parsed = parsePins({ _comment: 'hello', mystery: { sha256: 'c'.repeat(64) } })
    expect(Object.keys(parsed)).toEqual([])
  })

  it.each([null, undefined, 'string', 42, []])('returns empty for %p', (raw) => {
    expect(parsePins(raw)).toEqual({})
  })
})

describe('isSafeArchivePath — zip slip', () => {
  it.each([
    'bin/ffmpeg.exe',
    'ffmpeg-7.1-essentials_build/bin/ffmpeg.exe',
    'python.exe',
    'Lib/site-packages/thing.py',
    'a/b/c/d/e.txt'
  ])('accepts %s', (entry) => {
    expect(isSafeArchivePath(entry)).toBe(true)
  })

  it.each([
    ['parent traversal', '../evil.exe'],
    ['nested traversal', 'bin/../../evil.exe'],
    ['backslash traversal', '..\\evil.exe'],
    ['mixed traversal', 'bin\\..\\..\\Windows\\System32\\evil.dll'],
    ['posix absolute', '/etc/passwd'],
    ['windows absolute', 'C:\\Windows\\System32\\evil.dll'],
    ['backslash root', '\\Windows\\evil.dll'],
    ['UNC path', '\\\\server\\share\\evil.exe'],
    ['double-slash path', '//server/share/evil.exe'],
    ['NUL byte', 'bin/ffmpeg.exe\u0000.txt'],
    ['empty entry', ''],
    ['trailing dot segment', 'bin./ffmpeg.exe'],
    ['trailing space segment', 'bin /ffmpeg.exe']
  ])('rejects %s', (_label, entry) => {
    expect(isSafeArchivePath(entry)).toBe(false)
  })

  it('rejects traversal that only appears mid-path', () => {
    expect(isSafeArchivePath('a/b/../../../c')).toBe(false)
  })

  it('does not reject a filename merely containing dots', () => {
    expect(isSafeArchivePath('bin/lib.so.1.2.3')).toBe(true)
    expect(isSafeArchivePath('..hidden/file.txt')).toBe(true)
  })
})

describe('isInsideDir', () => {
  const dir = 'C:\\Users\\me\\AppData\\components\\ffmpeg'

  it('accepts a nested path', () => {
    expect(isInsideDir(dir, `${dir}\\bin\\ffmpeg.exe`)).toBe(true)
  })

  it('accepts the directory itself', () => {
    expect(isInsideDir(dir, dir)).toBe(true)
  })

  it('rejects a same-prefix sibling', () => {
    expect(isInsideDir(dir, `${dir}-evil\\x.exe`)).toBe(false)
  })

  it('rejects an escape', () => {
    expect(isInsideDir(dir, `${dir}\\..\\..\\evil.exe`)).toBe(false)
  })

  it('is case-insensitive, as Windows is', () => {
    expect(isInsideDir(dir, `${dir.toUpperCase()}\\bin\\ffmpeg.exe`)).toBe(true)
  })
})

describe('resumeDecision', () => {
  it('starts fresh with no partial file', () => {
    expect(resumeDecision(0, 1000)).toBe('start')
  })

  it('resumes a genuine partial', () => {
    expect(resumeDecision(400, 1000)).toBe('resume')
  })

  it('verifies rather than refetching when the partial is already complete', () => {
    expect(resumeDecision(1000, 1000)).toBe('verify')
  })

  it('discards a partial larger than the expected size', () => {
    // Corrupt, or the pinned version changed under us. Either way the bytes
    // cannot be trusted as a prefix.
    expect(resumeDecision(1200, 1000)).toBe('discard')
  })

  it('resumes blind when no size is known', () => {
    expect(resumeDecision(400, undefined)).toBe('resume')
  })

  it('treats a negative size as a fresh start', () => {
    expect(resumeDecision(-5, 1000)).toBe('start')
  })
})

describe('createRateMeter', () => {
  it('reports nothing on the first sample', () => {
    const meter = createRateMeter()
    expect(meter(0, 1000)).toBe(0)
  })

  it('measures a steady rate', () => {
    const meter = createRateMeter()
    meter(0, 0)
    const rate = meter(1_000_000, 1000)
    expect(rate).toBeGreaterThan(900_000)
    expect(rate).toBeLessThan(1_100_000)
  })

  it('smooths a spike rather than following it', () => {
    const meter = createRateMeter(0.3)
    meter(0, 0)
    meter(1_000_000, 1000)
    const spiked = meter(11_000_000, 2000)
    // A 10x jump should pull the average up but nowhere near 10x.
    expect(spiked).toBeLessThan(5_000_000)
    expect(spiked).toBeGreaterThan(1_000_000)
  })

  it('never reports a negative rate', () => {
    const meter = createRateMeter()
    meter(1000, 0)
    expect(meter(500, 1000)).toBeGreaterThanOrEqual(0)
  })

  it('holds steady when no time has passed', () => {
    const meter = createRateMeter()
    meter(0, 0)
    meter(1000, 1000)
    expect(meter(2000, 1000)).toBeGreaterThanOrEqual(0)
  })
})

describe('progress helpers', () => {
  const downloading = (received: number, total: number | null, rate = 0): ComponentState => ({
    status: 'downloading',
    receivedBytes: received,
    totalBytes: total,
    bytesPerSecond: rate
  })

  it('computes a fraction', () => {
    expect(progressFraction(downloading(250, 1000))).toBe(0.25)
  })

  it('reports a complete component as 1', () => {
    expect(progressFraction({ status: 'ready', version: '1', installedAt: 'x' })).toBe(1)
  })

  it('returns null without a total, so the UI shows an indeterminate bar', () => {
    expect(progressFraction(downloading(250, null))).toBeNull()
  })

  it('never exceeds 1 even if the server undercounted', () => {
    expect(progressFraction(downloading(1500, 1000))).toBe(1)
  })

  it('returns null for a zero total rather than dividing by zero', () => {
    expect(progressFraction(downloading(0, 0))).toBeNull()
  })

  it('computes an eta', () => {
    expect(etaSeconds(downloading(0, 1000, 100))).toBe(10)
  })

  it('reports zero eta once the bytes are in', () => {
    expect(etaSeconds(downloading(1000, 1000, 100))).toBe(0)
  })

  it('has no eta without a rate', () => {
    expect(etaSeconds(downloading(0, 1000, 0))).toBeNull()
  })

  it.each([
    [0, ''],
    [-5, ''],
    [512 * 1024, '512 KB/s'],
    [5 * 1024 * 1024, '5.0 MB/s']
  ])('formats rate %i as %s', (rate, expected) => {
    expect(formatRate(rate)).toBe(expected)
  })
})

describe('state predicates', () => {
  it('treats a download as busy', () => {
    expect(isBusy({ status: 'downloading', receivedBytes: 1, totalBytes: 2, bytesPerSecond: 1 })).toBe(true)
    expect(isBusy({ status: 'installing' })).toBe(true)
    expect(isBusy({ status: 'queued' })).toBe(true)
  })

  it('does not treat a finished or blocked component as busy', () => {
    expect(isBusy({ status: 'ready', version: '1', installedAt: 'x' })).toBe(false)
    expect(isBusy({ status: 'blocked', reason: 'no pin' })).toBe(false)
    expect(isBusy({ status: 'missing' })).toBe(false)
  })

  it('identifies terminal states', () => {
    expect(isTerminal({ status: 'ready', version: '1', installedAt: 'x' })).toBe(true)
    expect(isTerminal({ status: 'failed', reason: 'x', resumable: true })).toBe(true)
    expect(isTerminal({ status: 'blocked', reason: 'x' })).toBe(true)
    expect(isTerminal({ status: 'missing' })).toBe(false)
  })
})
