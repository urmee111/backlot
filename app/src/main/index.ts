import { app, BrowserWindow, session } from 'electron'
import { getSettings } from './settings'
import { applyThemeSource, currentTheme, watchSystemTheme, broadcastTheme } from './theme'
import { createMainWindow } from './window'
import { registerIpc, broadcastLibraryStatus } from './ipc'
import { registerBacklotScheme, registerBacklotProtocol } from './protocol'
import { openLibrary, closeLibrary } from './library/open'
import { initComponents, cancelAll as cancelComponentDownloads } from './components'

const isDev = !!process.env['ELECTRON_RENDERER_URL']

/**
 * Must happen at module load, before app.whenReady(). Electron will not accept
 * a privileged scheme registration after the app is ready, and without it
 * <video src="backlot://..."> cannot issue range requests.
 */
registerBacklotScheme()

/**
 * Single instance. Edge case A10: launching the app again must focus the
 * existing window, not open a second one. Later phases forward any URL
 * argument (a deep link from the Chrome extension) to the running instance.
 */
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows()
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  void app.whenReady().then(async () => {
    applyContentSecurityPolicy()
    registerBacklotProtocol()

    // Resolve the theme BEFORE creating the window, so backgroundColor and the
    // initial HTML both start correct. See theme.ts.
    const settings = getSettings()
    applyThemeSource(settings.theme)

    // Work out what is already installed before the window can ask.
    await initComponents()

    registerIpc()
    createMainWindow(currentTheme())

    // While the preference is 'system', follow the OS.
    watchSystemTheme((resolved) => {
      if (getSettings().theme === 'system') broadcastTheme(resolved)
    })

    // Reopen the last library in the background. The renderer shows the wizard
    // or an error screen based on the status it gets back, so a failure here is
    // a normal state rather than a crash: the drive may be unplugged (A7), the
    // folder deleted, or another instance may hold the lock (A11).
    if (settings.libraryRoot) {
      const outcome = await openLibrary(settings.libraryRoot)
      broadcastLibraryStatus(outcome.status)
      if (outcome.status.state !== 'open') {
        console.warn(`[library] could not reopen ${settings.libraryRoot}:`, outcome.status)
      }
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow(currentTheme())
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  /**
   * Close the database before exiting, so WAL is checkpointed and the library
   * lock is released. Electron does not await async listeners, so quitting is
   * cancelled once, the shutdown runs, and then quit is called again.
   */
  let shuttingDown = false
  app.on('before-quit', (event) => {
    if (shuttingDown) return
    event.preventDefault()
    shuttingDown = true
    // Abort any download in flight. Partial files are kept, so the next launch
    // resumes rather than starting the 85 MB again.
    cancelComponentDownloads()
    void closeLibrary()
      .catch((err) => console.error('[library] error during shutdown:', err))
      .finally(() => app.quit())
  })
}

/**
 * CSP is set as a response header rather than a meta tag so it also covers the
 * dev server. Dev needs 'unsafe-inline' for Vite's injected styles and eval for
 * its HMR client; production gets neither.
 *
 * `connect-src http://127.0.0.1:*` is here for the Phase 3 extension bridge and
 * the Phase 9 Ollama connection. `media-src backlot:` is the local media
 * protocol registered above.
 */
function applyContentSecurityPolicy(): void {
  const policy = isDev
    ? [
        "default-src 'self' backlot:",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' backlot: data: blob:",
        "media-src 'self' backlot: blob:",
        "font-src 'self' data:",
        "connect-src 'self' ws: http://127.0.0.1:* backlot:"
      ]
    : [
        "default-src 'self' backlot:",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' backlot: data: blob:",
        "media-src 'self' backlot: blob:",
        "font-src 'self' data:",
        "connect-src 'self' http://127.0.0.1:* backlot:",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'"
      ]

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [policy.join('; ')]
      }
    })
  })

  // Nothing in this app needs camera, mic, geolocation or notifications yet.
  // Phase 2's screen recorder requests 'media' explicitly; until then, deny all.
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(false)
  })
}
