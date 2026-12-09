import type {
  HardwareProfile,
  LibraryStats,
  LibraryStatus,
  RootValidation,
  Tier,
  TierSummary
} from './library'
import type {
  ComponentId,
  ComponentProgress,
  ComponentState,
  ComponentsSnapshot
} from './components'

/**
 * The single typed IPC surface.
 *
 * Rule for every later phase: no `ipcRenderer.send` anywhere in the renderer.
 * Everything goes through `window.api.invoke` / `window.api.on`, and every
 * channel is declared here so main and renderer cannot drift.
 *
 * Every handler that takes a payload validates it with Zod before touching the
 * database — see `main/validation.ts`. The renderer is treated as untrusted:
 * once it renders user-supplied captions and transcripts, it effectively is.
 */

export type ThemePreference = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'
export type MotionPreference = 'full' | 'reduced' | 'off'
export type Density = 'comfortable' | 'default' | 'compact'

export interface AppSettings {
  theme: ThemePreference
  motion: MotionPreference
  density: Density
  sidebarCollapsed: boolean
  /**
   * Machine-local, which is why it lives here and not in the library database:
   * the same library folder may sit at a different path on another machine, and
   * this value must be readable before any database is open.
   */
  libraryRoot: string | null
  wizardCompleted: boolean
  tier: Tier | null
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  motion: 'full',
  density: 'default',
  sidebarCollapsed: false,
  libraryRoot: null,
  wizardCompleted: false,
  tier: null
}

export interface WindowState {
  isMaximized: boolean
  isFullScreen: boolean
}

/** Request/response channels, used with `window.api.invoke`. */
export interface IpcChannels {
  'settings:get': { in: void; out: AppSettings }
  'settings:patch': { in: Partial<AppSettings>; out: AppSettings }
  'theme:get': { in: void; out: { preference: ThemePreference; resolved: ResolvedTheme } }
  'window:state': { in: void; out: WindowState }
  'window:minimize': { in: void; out: void }
  'window:toggle-maximize': { in: void; out: void }
  'window:close': { in: void; out: void }
  'app:info': { in: void; out: { version: string; electron: string; chrome: string; node: string } }

  // --- Phase 1: library ---------------------------------------------------
  'library:status': { in: void; out: LibraryStatus }
  /** Default suggestion for the wizard, already outside any cloud folder. */
  'library:suggest-path': { in: void; out: string }
  /** Native folder picker. Returns null when the user cancels. */
  'library:pick-folder': { in: void; out: string | null }
  /** Dry-run checks on a candidate folder: writable, space, cloud sync. */
  'library:validate': { in: { path: string }; out: RootValidation }
  /** Create or adopt a library at this path and open it. */
  'library:open': { in: { path: string }; out: LibraryStatus }
  'library:close': { in: void; out: LibraryStatus }
  'library:stats': { in: void; out: LibraryStats | null }
  /** Reveal the library folder in Explorer. */
  'library:reveal': { in: void; out: void }
  'library:backup-now': { in: void; out: { path: string; bytes: number } }

  // --- Phase 1: hardware and setup ---------------------------------------
  'hardware:detect': { in: void; out: HardwareProfile }
  'hardware:tiers': { in: void; out: TierSummary[] }
  'wizard:complete': { in: { tier: Tier }; out: AppSettings }

  // --- Phase 1: external components ---------------------------------------
  'components:snapshot': { in: void; out: ComponentsSnapshot }
  'components:install': { in: { id: ComponentId }; out: ComponentState }
  'components:install-all': { in: void; out: ComponentsSnapshot }
  'components:cancel': { in: { id: ComponentId }; out: void }
}

/** Push events, used with `window.api.on`. */
export interface IpcEvents {
  'theme:changed': ResolvedTheme
  'settings:changed': AppSettings
  'window:state-changed': WindowState
  'library:status-changed': LibraryStatus
  'components:changed': ComponentProgress
}

export type IpcChannel = keyof IpcChannels
export type IpcEvent = keyof IpcEvents

export const IPC_CHANNELS = [
  'settings:get',
  'settings:patch',
  'theme:get',
  'window:state',
  'window:minimize',
  'window:toggle-maximize',
  'window:close',
  'app:info',
  'library:status',
  'library:suggest-path',
  'library:pick-folder',
  'library:validate',
  'library:open',
  'library:close',
  'library:stats',
  'library:reveal',
  'library:backup-now',
  'hardware:detect',
  'hardware:tiers',
  'wizard:complete',
  'components:snapshot',
  'components:install',
  'components:install-all',
  'components:cancel'
] as const satisfies readonly IpcChannel[]

export const IPC_EVENTS = [
  'theme:changed',
  'settings:changed',
  'window:state-changed',
  'library:status-changed',
  'components:changed'
] as const satisfies readonly IpcEvent[]

/** Background colours used before the first paint, so there is no theme flash. */
export const PAINT_COLORS: Record<ResolvedTheme, string> = {
  light: '#FBF7F4',
  dark: '#17100E'
}
