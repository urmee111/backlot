import { contextBridge, ipcRenderer } from 'electron'
import { IPC_EVENTS, type IpcChannels, type IpcEvents } from '@shared/ipc'

/**
 * The only thing the renderer ever sees.
 *
 * Note what is NOT here: no `ipcRenderer`, no `require`, no node globals, no
 * arbitrary channel names. `on` only accepts channels from the shared event
 * list, so a compromised renderer cannot subscribe to something it shouldn't.
 */

const api = {
  invoke<K extends keyof IpcChannels>(
    channel: K,
    payload?: IpcChannels[K]['in']
  ): Promise<IpcChannels[K]['out']> {
    return ipcRenderer.invoke(channel, payload) as Promise<IpcChannels[K]['out']>
  },

  on<K extends keyof IpcEvents>(event: K, callback: (payload: IpcEvents[K]) => void): () => void {
    if (!(IPC_EVENTS as readonly string[]).includes(event)) {
      throw new Error(`Unknown IPC event: ${String(event)}`)
    }
    const listener = (_e: unknown, payload: IpcEvents[K]): void => callback(payload)
    ipcRenderer.on(event, listener as never)
    return () => ipcRenderer.off(event, listener as never)
  },

  platform: process.platform
}

export type RendererApi = typeof api

contextBridge.exposeInMainWorld('api', api)

/**
 * Theme bootstrap — this is what removes the flash of the wrong theme.
 *
 * It runs here rather than as an inline <script> in index.html because the
 * production CSP is `script-src 'self'`, which blocks inline scripts. The
 * preload runs before any page script, and `sendSync` gives us the resolved
 * theme without a round trip the first paint could race.
 */
try {
  const boot = ipcRenderer.sendSync('boot:appearance') as {
    theme: 'light' | 'dark'
    motion: 'full' | 'reduced' | 'off'
  }

  const apply = (): void => {
    const el = document.documentElement
    if (!el) return
    el.dataset.theme = boot.theme
    el.dataset.motion = boot.motion
    el.style.colorScheme = boot.theme
  }

  apply()
  if (!document.documentElement) {
    document.addEventListener('DOMContentLoaded', apply, { once: true })
  }
} catch {
  // If the bootstrap fails the app must still start; React applies the theme
  // on mount, one frame later.
}
