import { nativeTheme, BrowserWindow } from 'electron'
import type { ResolvedTheme, ThemePreference } from '@shared/ipc'
import { getSettings } from './settings'

/**
 * Theme resolution lives in the main process, not the renderer.
 *
 * Why: the resolved theme has to be known BEFORE the window is created, so the
 * window's backgroundColor and the initial HTML both start correct. Resolving
 * in the renderer gives you a flash of the wrong theme on every launch.
 *
 * The renderer must also not trust its own `prefers-color-scheme` — if it did,
 * an explicit light preference on a dark OS would fight the main process.
 * Main decides; the renderer applies.
 */

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference === 'system') return nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
  return preference
}

export function currentTheme(): ResolvedTheme {
  return resolveTheme(getSettings().theme)
}

/**
 * Keep Electron's own chrome (native dialogs, menus, scrollbars) in step with
 * the app's preference, and broadcast OS changes while the preference is
 * 'system'. Without `themeSource`, native dialogs stay on the OS theme and look
 * wrong against an explicitly-chosen app theme.
 */
export function applyThemeSource(preference: ThemePreference): void {
  nativeTheme.themeSource = preference
}

export function watchSystemTheme(onChange: (resolved: ResolvedTheme) => void): () => void {
  const handler = (): void => onChange(currentTheme())
  nativeTheme.on('updated', handler)
  return () => nativeTheme.off('updated', handler)
}

export function broadcastTheme(resolved: ResolvedTheme): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('theme:changed', resolved)
  }
}
