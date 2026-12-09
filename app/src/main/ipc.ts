import { ipcMain, BrowserWindow, app, dialog, shell } from 'electron'
import { join } from 'node:path'
import type { AppSettings, IpcChannels } from '@shared/ipc'
import type { LibraryStatus } from '@shared/library'
import { getSettings, patchSettings } from './settings'
import { applyThemeSource, currentTheme, broadcastTheme } from './theme'
import { windowState } from './window'
import { detectHardware, tierSummaries } from './system/hardware'
import { validateLibraryRoot, detectCloudSync } from './library/root'
import { openLibrary, closeLibrary, getStatus, getStats, backupNow, getRoot } from './library/open'
import {
  parseOrThrow,
  pathPayloadSchema,
  settingsPatchSchema,
  wizardCompleteSchema,
  componentPayloadSchema,
  ValidationError
} from './validation'
import {
  snapshot as componentsSnapshot,
  install as installComponentById,
  installAll as installAllComponents,
  cancel as cancelComponent,
  onComponentChange
} from './components'

/**
 * Every channel is registered here, typed against the shared contract and
 * validated with Zod before it can reach the database.
 *
 * One `handle` per channel, no loose `on`/`send`. The single exception is the
 * synchronous boot channel at the top, which exists so the preload can set the
 * theme before the first paint.
 */

type Handler<K extends keyof IpcChannels> = (
  payload: IpcChannels[K]['in'],
  win: BrowserWindow | null
) => IpcChannels[K]['out'] | Promise<IpcChannels[K]['out']>

function handle<K extends keyof IpcChannels>(channel: K, fn: Handler<K>): void {
  ipcMain.handle(channel, async (event, payload) => {
    try {
      return await fn(payload as IpcChannels[K]['in'], BrowserWindow.fromWebContents(event.sender))
    } catch (err) {
      // Validation failures are the renderer's fault and safe to report back.
      // Everything else is logged here and returned as a plain message, so an
      // internal path or stack never reaches the renderer.
      if (err instanceof ValidationError) throw err
      console.error(`[ipc] ${channel} failed:`, err)
      throw new Error(err instanceof Error ? err.message : `${channel} failed`)
    }
  })
}

function broadcast<T>(event: string, payload: T): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(event, payload)
  }
}

function broadcastSettings(settings: AppSettings): void {
  broadcast('settings:changed', settings)
}

export function broadcastLibraryStatus(status: LibraryStatus): void {
  broadcast('library:status-changed', status)
}

export function registerIpc(): void {
  // Component progress is pushed, not polled: a download emits several times a
  // second and the renderer should not be asking.
  onComponentChange((id, state) => broadcast('components:changed', { id, state }))

  /**
   * Synchronous, and deliberately so: the preload needs the resolved theme
   * before the first paint. This is the only sendSync channel in the app.
   */
  ipcMain.on('boot:appearance', (event) => {
    const settings = getSettings()
    event.returnValue = { theme: currentTheme(), motion: settings.motion }
  })

  // --- Settings and appearance -------------------------------------------

  handle('settings:get', () => getSettings())

  handle('settings:patch', (patch) => {
    const clean = parseOrThrow('settings:patch', settingsPatchSchema, patch ?? {})
    const before = getSettings().theme
    const next = patchSettings(clean as Partial<AppSettings>)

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

  // --- Window ------------------------------------------------------------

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

  // --- Library -----------------------------------------------------------

  handle('library:status', () => getStatus())

  /**
   * A default that is deliberately NOT inside Documents on Windows, because
   * Documents is commonly redirected into OneDrive. Falls back to the user's
   * home folder if even that turns out to be synced.
   */
  handle('library:suggest-path', () => {
    const candidates = [
      join(app.getPath('home'), 'Backlot'),
      join(app.getPath('documents'), 'Backlot'),
      join(app.getPath('userData'), 'Library')
    ]
    return candidates.find((c) => detectCloudSync(c) === null) ?? candidates[0]!
  })

  handle('library:pick-folder', async (_p, win) => {
    const result = await dialog.showOpenDialog(win ?? BrowserWindow.getAllWindows()[0]!, {
      title: 'Choose a folder for your Backlot library',
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: 'Use this folder'
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]!
  })

  handle('library:validate', (payload) => {
    const { path } = parseOrThrow('library:validate', pathPayloadSchema, payload)
    return validateLibraryRoot(path)
  })

  handle('library:open', async (payload) => {
    const { path } = parseOrThrow('library:open', pathPayloadSchema, payload)
    const outcome = await openLibrary(path)

    if (outcome.status.state === 'open') {
      patchSettings({ libraryRoot: path })
      if (outcome.appliedMigrations.length > 0) {
        console.info(
          `[library] applied ${outcome.appliedMigrations.join(', ')}` +
            (outcome.backupPath ? ` (backed up to ${outcome.backupPath})` : '')
        )
      }
    }

    broadcastLibraryStatus(outcome.status)
    return outcome.status
  })

  handle('library:close', async () => {
    const status = await closeLibrary()
    broadcastLibraryStatus(status)
    return status
  })

  handle('library:stats', () => getStats())

  handle('library:reveal', async () => {
    const root = getRoot()
    if (root) await shell.openPath(root)
  })

  handle('library:backup-now', () => backupNow())

  // --- Hardware and first run --------------------------------------------

  handle('hardware:detect', () => detectHardware())

  handle('hardware:tiers', () => tierSummaries(detectHardware()))

  handle('wizard:complete', (payload) => {
    const { tier } = parseOrThrow('wizard:complete', wizardCompleteSchema, payload)
    const next = patchSettings({ tier, wizardCompleted: true })
    broadcastSettings(next)
    return next
  })

  // --- External components -----------------------------------------------

  handle('components:snapshot', () => componentsSnapshot())

  handle('components:install', async (payload) => {
    const { id } = parseOrThrow('components:install', componentPayloadSchema, payload)
    return installComponentById(id)
  })

  handle('components:install-all', () => installAllComponents())

  handle('components:cancel', (payload) => {
    const { id } = parseOrThrow('components:cancel', componentPayloadSchema, payload)
    cancelComponent(id)
  })
}
