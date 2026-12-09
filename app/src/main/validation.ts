import { z } from 'zod'
import type { Tier } from '@shared/library'

/**
 * Zod schemas for every IPC payload that carries data.
 *
 * Why validate at all, when TypeScript already types the channel? Because
 * types vanish at runtime. A compromised or buggy renderer can invoke any
 * channel with any value, and from Phase 2 the renderer displays captions and
 * transcripts pulled off the public internet. Treating it as untrusted is the
 * cheap, boring option.
 *
 * Zod lives in main only, so the renderer bundle never pays for it.
 */

/**
 * A path from the renderer is never trusted. It must be absolute, must not
 * contain a NUL byte (which truncates the string inside Windows APIs), and
 * must be a plausible length.
 */
export const absolutePathSchema = z
  .string()
  .min(3, 'That path is too short to be a folder.')
  .max(32767)
  .refine((p) => !p.includes('\u0000'), 'That path contains an invalid character.')
  .refine(
    (p) => /^[a-zA-Z]:[\\/]/.test(p) || /^\\\\[^\\/]/.test(p) || p.startsWith('/'),
    'Please choose a full folder path, such as D:\\Backlot.'
  )

export const pathPayloadSchema = z.object({ path: absolutePathSchema })

export const TIERS = ['minimal', 'standard', 'good', 'strong'] as const satisfies readonly Tier[]

export const tierSchema = z.enum(TIERS)

export const wizardCompleteSchema = z.object({ tier: tierSchema })

export const COMPONENT_IDS = ['python', 'ffmpeg', 'ytdlp', 'gallerydl'] as const

export const componentIdSchema = z.enum(COMPONENT_IDS)

export const componentPayloadSchema = z.object({ id: componentIdSchema })

export const settingsPatchSchema = z
  .object({
    theme: z.enum(['light', 'dark', 'system']),
    motion: z.enum(['full', 'reduced', 'off']),
    density: z.enum(['comfortable', 'default', 'compact']),
    sidebarCollapsed: z.boolean(),
    libraryRoot: absolutePathSchema.nullable(),
    wizardCompleted: z.boolean(),
    tier: tierSchema.nullable()
  })
  .partial()
  // Reject unknown keys rather than silently dropping them: a typo'd key in the
  // renderer should fail loudly in development, not half-apply.
  .strict()

/** Thrown when a payload fails validation. Surfaced to the renderer as a message. */
export class ValidationError extends Error {
  constructor(
    readonly channel: string,
    readonly issues: string[]
  ) {
    super(`Invalid request on ${channel}: ${issues.join('; ')}`)
    this.name = 'ValidationError'
  }
}

export function parseOrThrow<T>(channel: string, schema: z.ZodType<T>, payload: unknown): T {
  const result = schema.safeParse(payload)
  if (result.success) return result.data
  throw new ValidationError(
    channel,
    result.error.issues.map((i) => `${i.path.join('.') || 'payload'}: ${i.message}`)
  )
}
