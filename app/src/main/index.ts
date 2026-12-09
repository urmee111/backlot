import { app, BrowserWindow, session } from 'electron'
import { getSettings } from './settings'
import { applyThemeSource, currentTheme, watchSystemTheme, broadcastTheme } from './theme'
import { createMainWindow } from './window'
import { registerIpc } from './ipc'

const isDev = !!process.env['ELECTRON_RENDERER_URL']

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

  void app.whenReady().then(() => {
    applyContentSecurityPolicy()

    // Resolve the theme BEFORE creating the window, so backgroundColor and the
    // initial HTML both start correct. See theme.ts.
    const settings = getSettings()
    applyThemeSource(settings.theme)

    registerIpc()
    createMainWindow(currentTheme())

    // While the preference is 'system', follow the OS.
    watchSystemTheme((resolved) => {
      if (getSettings().theme === 'system') broadcastTheme(resolved)
    })

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow(currentTheme())
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}

/**
 * CSP is set as a response header rather than a meta tag so it also covers the
 * dev server. Dev needs 'unsafe-inline' for Vite's injected styles and eval for
 * its HMR client; production gets neither.
 *
 * `connect-src http://127.0.0.1:*` is here for the Phase 3 extension bridge and
 * the Phase 9 Ollama connection. `media-src backlot:` is the Phase 1 protocol.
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
        "connect-src 'self' ws: http://127.0.0.1:*"
      ]
    : [
        "default-src 'self' backlot:",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' backlot: data: blob:",
        "media-src 'self' backlot: blob:",
        "font-src 'self' data:",
        "connect-src 'self' http://127.0.0.1:*",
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
