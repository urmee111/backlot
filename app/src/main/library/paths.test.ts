import { describe, it, expect } from 'vitest'
import {
  sanitiseStem,
  buildFilename,
  truncateGraphemes,
  countGraphemes,
  mediaRelPath,
  derivedRelPath,
  isInsideRoot,
  resolveInRoot,
  exceedsMaxPath,
  MAX_TITLE_GRAPHEMES
} from './paths'

/**
 * These tests map directly onto EDGE-CASES.md B26–B34 and D7.
 * Four of them are on the "ten that sink projects" list.
 */

describe('sanitiseStem — illegal characters (B27)', () => {
  it('strips every character Windows forbids', () => {
    expect(sanitiseStem('a<b>c:d"e/f\\g|h?i*j')).toBe('a b c d e f g h i j')
  })

  it('strips control characters', () => {
    expect(sanitiseStem('clean\u0000\u0007\u001Fname')).toBe('clean name')
  })

  it('keeps characters that are legal but look risky', () => {
    expect(sanitiseStem("Nike's #1 ad (2026) — 50% off!")).toBe("Nike's #1 ad (2026) — 50% off!")
  })
})

describe('sanitiseStem — bidi control characters (B32)', () => {
  it('removes invisible bidi overrides used to disguise extensions', () => {
    // "exploit\u202Etxt.exe" renders as "exploitexe.txt" in Explorer.
    expect(sanitiseStem('exploit\u202Etxt.exe')).toBe('exploittxt.exe')
  })

  it('keeps genuine right-to-left text intact', () => {
    expect(sanitiseStem('إعلان نايكي')).toBe('إعلان نايكي')
  })
})

describe('sanitiseStem — trailing dots and spaces (B29)', () => {
  it('strips trailing dots, which Windows silently drops', () => {
    expect(sanitiseStem('my video...')).toBe('my video')
  })

  it('strips trailing spaces', () => {
    expect(sanitiseStem('my video   ')).toBe('my video')
  })

  it('strips a mix of both', () => {
    expect(sanitiseStem('my video . . ')).toBe('my video')
  })

  it('strips leading dots so the file is not hidden', () => {
    expect(sanitiseStem('...hidden')).toBe('hidden')
  })
})

describe('sanitiseStem — reserved device names (B28)', () => {
  it.each(['CON', 'PRN', 'AUX', 'NUL', 'COM1', 'LPT9', 'con', 'NuL'])(
    'escapes reserved name %s',
    (name) => {
      expect(sanitiseStem(name)).toBe(`_${name}`)
    }
  )

  it('escapes a reserved name even with an extension-like suffix', () => {
    expect(sanitiseStem('NUL.mp4')).toBe('_NUL.mp4')
  })

  it('leaves names that merely start with a reserved word', () => {
    expect(sanitiseStem('CONTENT strategy')).toBe('CONTENT strategy')
  })
})

describe('truncateGraphemes — never splits a cluster (B30)', () => {
  it('does not split a ZWJ emoji sequence', () => {
    const family = '👨‍👩‍👧‍👦'
    expect(countGraphemes(family)).toBe(1)
    expect(truncateGraphemes(family + family, 1)).toBe(family)
  })

  it('does not split a Bengali conjunct', () => {
    // ক্ষ is ক + ্ + ষ — three code points, one grapheme.
    const text = 'ক্ষমতা'
    const cut = truncateGraphemes(text, 2)
    expect(cut).toBe('ক্ষম')
    expect(countGraphemes(cut)).toBe(2)
  })

  it('does not split a combining accent', () => {
    expect(truncateGraphemes('e\u0301abc', 1)).toBe('e\u0301')
  })

  it('returns empty for a non-positive limit', () => {
    expect(truncateGraphemes('abc', 0)).toBe('')
  })
})

describe('sanitiseStem — length (B30, B34)', () => {
  it('caps a very long title at the grapheme limit', () => {
    const long = 'a'.repeat(500)
    expect(countGraphemes(sanitiseStem(long))).toBe(MAX_TITLE_GRAPHEMES)
  })

  it('caps emoji titles by grapheme, not code unit', () => {
    const out = sanitiseStem('🎬'.repeat(200))
    expect(countGraphemes(out)).toBe(MAX_TITLE_GRAPHEMES)
  })

  it('does not leave a trailing dot after truncation', () => {
    const title = 'x'.repeat(MAX_TITLE_GRAPHEMES - 1) + '.' + 'y'.repeat(50)
    expect(sanitiseStem(title).endsWith('.')).toBe(false)
  })
})

describe('sanitiseStem — empty results (B26, B31)', () => {
  it.each([null, undefined, '', '   ', '///', '...', '\u0000'])(
    'returns empty for %p so the caller can fall back',
    (input) => {
      expect(sanitiseStem(input as string)).toBe('')
    }
  )

  it('keeps an emoji-only title', () => {
    expect(sanitiseStem('🔥🔥🔥')).toBe('🔥🔥🔥')
  })

  it('normalises to NFC so disk and database agree (A9)', () => {
    const decomposed = 'cafe\u0301'
    const composed = 'caf\u00e9'
    expect(sanitiseStem(decomposed)).toBe(composed)
  })

  it('collapses newlines and tabs from pasted captions', () => {
    expect(sanitiseStem('line one\n\n\tline two')).toBe('line one line two')
  })
})

describe('buildFilename (B33)', () => {
  it('appends an id so identical titles never collide', () => {
    const a = buildFilename({ title: 'Same title', ext: 'mp4', id: 'aaaa1111' })
    const b = buildFilename({ title: 'Same title', ext: 'mp4', id: 'bbbb2222' })
    expect(a).toBe('Same title__aaaa1111.mp4')
    expect(b).toBe('Same title__bbbb2222.mp4')
    expect(a).not.toBe(b)
  })

  it('falls back when the title sanitises away', () => {
    expect(buildFilename({ title: '///', ext: 'mp4', id: 'id123456' })).toBe('untitled__id123456.mp4')
  })

  it('uses the supplied fallback before "untitled"', () => {
    expect(buildFilename({ title: '', ext: 'jpg', id: 'id123456', fallback: 'IG-9912' })).toBe(
      'IG-9912__id123456.jpg'
    )
  })

  it('sanitises a hostile extension', () => {
    expect(buildFilename({ title: 'clip', ext: '../../evil', id: 'id123456' })).toBe(
      'clip__id123456.evil'
    )
  })

  it('generates a distinct id when none is supplied', () => {
    const a = buildFilename({ title: 'x', ext: 'mp4' })
    const b = buildFilename({ title: 'x', ext: 'mp4' })
    expect(a).not.toBe(b)
  })
})

describe('relative paths', () => {
  it('sharded by year and month, always forward slashes', () => {
    const when = new Date(Date.UTC(2026, 11, 9))
    expect(mediaRelPath('Instagram', 'clip__abcd1234.mp4', when)).toBe(
      'Instagram/2026/12/clip__abcd1234.mp4'
    )
  })

  it('pads a single-digit month', () => {
    const when = new Date(Date.UTC(2027, 0, 5))
    expect(mediaRelPath('YouTube', 'a__b.mp4', when)).toContain('/2027/01/')
  })

  it('falls back to Other for an unusable source folder', () => {
    expect(mediaRelPath('///', 'a__b.mp4', new Date(Date.UTC(2026, 0, 1)))).toBe(
      'Other/2026/01/a__b.mp4'
    )
  })

  it('shards derived files by the first two characters of the id', () => {
    expect(derivedRelPath('thumbs', 'AB12cd34')).toBe('Derived/thumbs/ab/AB12cd34.webp')
  })
})

describe('isInsideRoot — path confinement', () => {
  const root = 'C:\\Users\\me\\Library'

  it('accepts a file inside the root', () => {
    expect(isInsideRoot(root, 'C:\\Users\\me\\Library\\Media\\a.mp4')).toBe(true)
  })

  it('accepts the root itself', () => {
    expect(isInsideRoot(root, root)).toBe(true)
  })

  it('rejects a sibling with the same prefix', () => {
    expect(isInsideRoot(root, 'C:\\Users\\me\\Library-evil\\a.mp4')).toBe(false)
  })

  it('rejects traversal out of the root', () => {
    expect(isInsideRoot(root, 'C:\\Users\\me\\Library\\..\\..\\.ssh\\id_rsa')).toBe(false)
  })

  it('is case-insensitive, as Windows is', () => {
    expect(isInsideRoot(root, 'C:\\users\\ME\\library\\Media\\a.mp4')).toBe(true)
  })
})

describe('resolveInRoot', () => {
  const root = 'C:\\Users\\me\\Library'

  it('resolves a normal relative path', () => {
    expect(resolveInRoot(root, 'Media/Instagram/2026/12/a__b.mp4')).toContain('a__b.mp4')
  })

  it('refuses an absolute path', () => {
    expect(resolveInRoot(root, 'C:\\Windows\\System32\\config\\SAM')).toBeNull()
  })

  it('refuses a rooted path', () => {
    expect(resolveInRoot(root, '/etc/passwd')).toBeNull()
  })

  it('refuses traversal', () => {
    expect(resolveInRoot(root, '../../secrets.txt')).toBeNull()
  })

  it('refuses empty input', () => {
    expect(resolveInRoot(root, '')).toBeNull()
  })
})

describe('exceedsMaxPath (B34)', () => {
  it('flags a path approaching the Windows limit', () => {
    expect(exceedsMaxPath('C:\\' + 'a'.repeat(250))).toBe(true)
  })

  it('accepts an ordinary path', () => {
    expect(exceedsMaxPath('C:\\Users\\me\\Library\\Media\\Instagram\\2026\\12\\clip__ab12cd34.mp4')).toBe(
      false
    )
  })
})
