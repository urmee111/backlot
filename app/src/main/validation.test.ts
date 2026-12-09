import { describe, it, expect } from 'vitest'
import {
  absolutePathSchema,
  pathPayloadSchema,
  settingsPatchSchema,
  tierSchema,
  wizardCompleteSchema,
  parseOrThrow,
  ValidationError
} from './validation'

/**
 * These assert the IPC boundary rejects what it should.
 *
 * Written partly because the regexes here are backslash-heavy and easy to get
 * subtly wrong in a way that still compiles — a character class that lost an
 * escape would quietly accept relative paths forever.
 */

describe('absolutePathSchema', () => {
  it.each([
    'C:\\Backlot',
    'C:/Backlot',
    'D:\\Work\\References\\Backlot',
    'Z:/lib',
    '\\\\fileserver\\share\\Backlot',
    '/home/user/Backlot'
  ])('accepts %s', (path) => {
    expect(absolutePathSchema.safeParse(path).success).toBe(true)
  })

  it.each([
    ['a relative path', 'Backlot'],
    ['a bare folder name', 'my library'],
    ['a dot-relative path', './Backlot'],
    ['a parent-relative path', '..\\Backlot'],
    ['a drive letter with no separator', 'C:Backlot'],
    ['an empty string', ''],
    ['something too short', 'C:']
  ])('rejects %s', (_label, path) => {
    expect(absolutePathSchema.safeParse(path).success).toBe(false)
  })

  it('rejects an embedded NUL byte', () => {
    // A NUL truncates the string inside Windows APIs, so "C:\ok\0..\..\evil"
    // can be validated as one path and act as another.
    expect(absolutePathSchema.safeParse('C:\\Backlot\u0000.txt').success).toBe(false)
  })

  it('rejects a single backslash prefix, which is not a UNC path', () => {
    expect(absolutePathSchema.safeParse('\\Backlot').success).toBe(false)
  })

  it('rejects an absurdly long path', () => {
    expect(absolutePathSchema.safeParse('C:\\' + 'a'.repeat(40000)).success).toBe(false)
  })
})

describe('pathPayloadSchema', () => {
  it('accepts a well-formed payload', () => {
    expect(pathPayloadSchema.safeParse({ path: 'C:\\Backlot' }).success).toBe(true)
  })

  it.each([
    [{}, 'a missing path'],
    [{ path: 42 }, 'a non-string path'],
    [{ path: null }, 'a null path'],
    [null, 'a null payload'],
    [undefined, 'an undefined payload'],
    ['C:\\Backlot', 'a bare string instead of an object']
  ])('rejects %#: %s', (payload, _label) => {
    expect(pathPayloadSchema.safeParse(payload).success).toBe(false)
  })
})

describe('settingsPatchSchema', () => {
  it('accepts a partial patch', () => {
    expect(settingsPatchSchema.safeParse({ theme: 'dark' }).success).toBe(true)
  })

  it('accepts an empty patch', () => {
    expect(settingsPatchSchema.safeParse({}).success).toBe(true)
  })

  it('accepts clearing the library root', () => {
    expect(settingsPatchSchema.safeParse({ libraryRoot: null }).success).toBe(true)
  })

  it('rejects an unknown key rather than silently dropping it', () => {
    expect(settingsPatchSchema.safeParse({ nope: true }).success).toBe(false)
  })

  it('rejects an invalid enum value', () => {
    expect(settingsPatchSchema.safeParse({ theme: 'midnight' }).success).toBe(false)
  })

  it('rejects a relative library root', () => {
    expect(settingsPatchSchema.safeParse({ libraryRoot: 'Backlot' }).success).toBe(false)
  })

  it('rejects a wrong type on a known key', () => {
    expect(settingsPatchSchema.safeParse({ sidebarCollapsed: 'yes' }).success).toBe(false)
  })
})

describe('tier schemas', () => {
  it.each(['minimal', 'standard', 'good', 'strong'])('accepts tier %s', (tier) => {
    expect(tierSchema.safeParse(tier).success).toBe(true)
  })

  it('rejects an unknown tier', () => {
    expect(tierSchema.safeParse('ludicrous').success).toBe(false)
  })

  it('requires a tier in the wizard payload', () => {
    expect(wizardCompleteSchema.safeParse({}).success).toBe(false)
    expect(wizardCompleteSchema.safeParse({ tier: 'good' }).success).toBe(true)
  })
})

describe('parseOrThrow', () => {
  it('returns parsed data on success', () => {
    expect(parseOrThrow('library:open', pathPayloadSchema, { path: 'C:\\Backlot' })).toEqual({
      path: 'C:\\Backlot'
    })
  })

  it('throws ValidationError naming the channel', () => {
    try {
      parseOrThrow('library:open', pathPayloadSchema, { path: 'nope' })
      expect.unreachable('should have thrown')
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).channel).toBe('library:open')
      expect((err as ValidationError).issues.length).toBeGreaterThan(0)
      expect((err as ValidationError).message).toContain('library:open')
    }
  })
})
