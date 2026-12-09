import { create } from 'zustand'
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type ResolvedTheme,
  type WindowState
} from '@shared/ipc'
import type { LibraryStatus } from '@shared/library'

/**
 * UI state only. Library data (items, tags, boards) arrives through TanStack
 * Query over IPC from Phase 4 onward and does NOT live here — mixing server
 * state into a client store is how these apps end up with stale grids.
 *
 * `libraryStatus` is the exception, and only because it is a single value that
 * gates the whole shell: it decides between the wizard, an error screen and the
 * app itself.
 */

export type SectionId =
  | 'library'
  | 'frames'
  | 'favorites'
  | 'collections'
  | 'boards'
  | 'settings'

interface UiState {
  settings: AppSettings
  resolvedTheme: ResolvedTheme
  windowState: WindowState
  libraryStatus: LibraryStatus
  /** False until the first status has arrived, so we do not flash the wizard. */
  libraryReady: boolean
  /** False until settings arrive from main, for the same reason. */
  settingsReady: boolean
  section: SectionId
  commandOpen: boolean
  /** Phase 2 replaces this with the real job queue count. */
  queueCount: number

  setSection: (section: SectionId) => void
  setCommandOpen: (open: boolean) => void
  setResolvedTheme: (theme: ResolvedTheme) => void
  setSettings: (settings: AppSettings) => void
  setWindowState: (state: WindowState) => void
  setLibraryStatus: (status: LibraryStatus) => void
  patchSettings: (patch: Partial<AppSettings>) => Promise<void>
  refreshLibraryStatus: () => Promise<void>
}

export const useUi = create<UiState>((set) => ({
  settings: DEFAULT_SETTINGS,
  resolvedTheme: 'light',
  windowState: { isMaximized: false, isFullScreen: false },
  libraryStatus: { state: 'none' },
  libraryReady: false,
  settingsReady: false,
  section: 'library',
  commandOpen: false,
  queueCount: 0,

  setSection: (section) => set({ section }),
  setCommandOpen: (commandOpen) => set({ commandOpen }),
  setResolvedTheme: (resolvedTheme) => set({ resolvedTheme }),
  setSettings: (settings) => set({ settings, settingsReady: true }),
  setWindowState: (windowState) => set({ windowState }),
  setLibraryStatus: (libraryStatus) => set({ libraryStatus, libraryReady: true }),

  patchSettings: async (patch) => {
    const next = await window.api.invoke('settings:patch', patch)
    set({ settings: next })
  },

  refreshLibraryStatus: async () => {
    const status = await window.api.invoke('library:status')
    set({ libraryStatus: status, libraryReady: true })
  }
}))
