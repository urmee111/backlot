import { ipcMain, BrowserWindow, app } from 'electron'
import type { AppSettings, IpcChannels } from '@shared/ipc'
import { getSettings, patchSettings } from './settings'
import { applyThemeSource, currentTheme, broadcastTheme } from './theme'
import { windowState } from './window'

/**
 * Every channel is registered here, typed against the shared contract.
 *
 * Phase 1 adds Zod validation at the top of each handler. The shape below —
 * one `handle` per channel, no loose `on`/`send` — is what makes that a
 * mechanical change rather than an audit.
 */

type Handler<K extends keyof IpcChannels> = (
  payload: IpcChannels[K]['in'],
  win: BrowserWindow | null
) => IpcChannels[K]['out'] | Promise<IpcChannels[K]['out']>

function handle<K extends keyof IpcChannels>(channel: K, fn: Handler<K>): void {
  ipcMain.handle(channel, (event, payload) =>
    fn(payload as IpcChannels[K]['in'], BrowserWindow.fromWebContents(event.sender))
  )
}

function broadcastSettings(settings: AppSettings): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('settings:changed', settings)
  }
}

export function registerIpc(): void {
  /**
   * Synchronous, and deliberately so: the preload needs the resolved theme
   * before the first paint. This is the only sendSync channel in the app.
   */
  ipcMain.on('boot:appearance', (event) => {
    const settings = getSettings()
    event.returnValue = { theme: currentTheme(), motion: settings.motion }
  })

  handle('settings:get', () => getSettings())

  handle('settings:patch', (patch) => {
    const before = getSettings().theme
    const next = patchSettings(patch)

    if (next.theme !== before) {
      applyThemeSource(next.theme)
      broadcastTheme(currentTheme())
    }
    broadcastSettings(next)
    return next
  })

  handle('theme:get', () => ({
    preference: getSettings().theme,
    resolved: currentTheme()
  }))

  handle('window:state', (_p, win) =>
    win ? windowState(win) : { isMaximized: false, isFullScreen: false }
  )

  handle('window:minimize', (_p, win) => {
    win?.minimize()
  })

  handle('window:toggle-maximize', (_p, win) => {
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })

  handle('window:close', (_p, win) => {
    win?.close()
  })

  handle('app:info', () => ({
    version: app.getVersion(),
    electron: process.versions.electron ?? '',
    chrome: process.versions.chrome ?? '',
    node: process.versions.node ?? ''
  }))
}
