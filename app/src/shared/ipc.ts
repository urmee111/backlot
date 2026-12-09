/**
 * The single typed IPC surface.
 *
 * Rule for every later phase: no `ipcRenderer.send` anywhere in the renderer.
 * Everything goes through `window.api.invoke` / `window.api.on`, and every
 * channel is declared here so main and renderer cannot drift.
 *
 * In Phase 1 each handler also validates its payload with Zod before touching
 * the database. The renderer is treated as untrusted — once it renders
 * user-supplied captions and transcripts, it effectively is.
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
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  motion: 'full',
  density: 'default',
  sidebarCollapsed: false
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
}

/** Push events, used with `window.api.on`. */
export interface IpcEvents {
  'theme:changed': ResolvedTheme
  'settings:changed': AppSettings
  'window:state-changed': WindowState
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
  'app:info'
] as const satisfies readonly IpcChannel[]

export const IPC_EVENTS = [
  'theme:changed',
  'settings:changed',
  'window:state-changed'
] as const satisfies readonly IpcEvent[]

/** Background colours used before the first paint, so there is no theme flash. */
export const PAINT_COLORS: Record<ResolvedTheme, string> = {
  light: '#FBF7F4',
  dark: '#17100E'
}
