import { app } from 'electron'
import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { DEFAULT_SETTINGS, type AppSettings } from '@shared/ipc'

/**
 * A deliberately tiny JSON store for app-level preferences.
 *
 * This is NOT the library database. Library data lives in SQLite under the
 * user's chosen library root. These settings are machine-local and must be
 * readable before the library — the theme has to resolve before the window is
 * created, which is long before any library is open. `libraryRoot` lives here
 * for the same reason, and because the same library folder may sit at a
 * different path on a different machine.
 */

const FILE = join(app.getPath('userData'), 'settings.json')

let cache: AppSettings | null = null

function sanitise(raw: unknown): AppSettings {
  if (typeof raw !== 'object' || raw === null) return { ...DEFAULT_SETTINGS }
  const r = raw as Record<string, unknown>

  const pick = <K extends keyof AppSettings>(
    key: K,
    allowed: readonly AppSettings[K][]
  ): AppSettings[K] =>
    allowed.includes(r[key] as AppSettings[K]) ? (r[key] as AppSettings[K]) : DEFAULT_SETTINGS[key]

  const bool = <K extends keyof AppSettings>(key: K): boolean =>
    typeof r[key] === 'boolean' ? (r[key] as boolean) : (DEFAULT_SETTINGS[key] as boolean)

  return {
    theme: pick('theme', ['light', 'dark', 'system']),
    motion: pick('motion', ['full', 'reduced', 'off']),
    density: pick('density', ['comfortable', 'default', 'compact']),
    sidebarCollapsed: bool('sidebarCollapsed'),
    // A non-string or empty libraryRoot means "not chosen yet", which sends the
    // user back to the wizard rather than crashing on an undefined path.
    libraryRoot:
      typeof r.libraryRoot === 'string' && r.libraryRoot.trim().length > 0
        ? r.libraryRoot
        : null,
    wizardCompleted: bool('wizardCompleted'),
    tier: pick('tier', ['minimal', 'standard', 'good', 'strong', null])
  }
}

export function getSettings(): AppSettings {
  if (cache) return cache
  try {
    cache = existsSync(FILE) ? sanitise(JSON.parse(readFileSync(FILE, 'utf8'))) : { ...DEFAULT_SETTINGS }
  } catch {
    // A corrupt settings file must never stop the app from starting.
    cache = { ...DEFAULT_SETTINGS }
  }
  return cache
}

export function patchSettings(patch: Partial<AppSettings>): AppSettings {
  const next = sanitise({ ...getSettings(), ...patch })
  cache = next
  try {
    mkdirSync(dirname(FILE), { recursive: true })
    // Write-then-rename: a crash mid-write must not leave a truncated file.
    const tmp = `${FILE}.tmp`
    writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8')
    renameSync(tmp, FILE)
  } catch {
    // Keep the in-memory value; the user's session still behaves correctly.
  }
  return next
}
