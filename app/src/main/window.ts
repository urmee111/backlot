import { BrowserWindow, shell } from 'electron'
import { join } from 'node:path'
import { PAINT_COLORS, type ResolvedTheme, type WindowState } from '@shared/ipc'

const isDev = !!process.env['ELECTRON_RENDERER_URL']

export function windowState(win: BrowserWindow): WindowState {
  return { isMaximized: win.isMaximized(), isFullScreen: win.isFullScreen() }
}

export function createMainWindow(resolvedTheme: ResolvedTheme): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,

    // Frameless: we draw the title bar ourselves so it can carry the warm
    // palette. See components/shell/TitleBar.tsx.
    frame: false,

    // Never show an unpainted window. Combined with the pre-resolved theme and
    // the inline script in index.html, this is what removes the theme flash.
    show: false,
    backgroundColor: PAINT_COLORS[resolvedTheme],

    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      // Media playback in later phases needs this off (we control the sources
      // through the backlot:// protocol handler, not arbitrary remote origins).
      allowRunningInsecureContent: false
    }
  })

  win.once('ready-to-show', () => win.show())

  // Hardening: nothing in this app should ever navigate away or open a second
  // window. External links go to the user's browser, explicitly.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })

  win.webContents.on('will-navigate', (event, url) => {
    const allowed = isDev && url.startsWith(process.env['ELECTRON_RENDERER_URL'] ?? '\u0000')
    if (!allowed) {
      event.preventDefault()
      if (url.startsWith('https://')) void shell.openExternal(url)
    }
  })

  const pushState = (): void => {
    if (!win.isDestroyed()) win.webContents.send('window:state-changed', windowState(win))
  }
  win.on('maximize', pushState)
  win.on('unmaximize', pushState)
  win.on('enter-full-screen', pushState)
  win.on('leave-full-screen', pushState)

  if (isDev) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'] as string)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}
