import { create } from 'zustand'
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type ResolvedTheme,
  type WindowState
} from '@shared/ipc'

/**
 * UI state only. Library data (items, tags, boards) arrives through TanStack
 * Query over IPC from Phase 4 onward and does NOT live here — mixing server
 * state into a client store is how these apps end up with stale grids.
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
  section: SectionId
  commandOpen: boolean
  /** Phase 2 replaces this with the real job queue count. */
  queueCount: number

  setSection: (section: SectionId) => void
  setCommandOpen: (open: boolean) => void
  setResolvedTheme: (theme: ResolvedTheme) => void
  setSettings: (settings: AppSettings) => void
  setWindowState: (state: WindowState) => void
  patchSettings: (patch: Partial<AppSettings>) => Promise<void>
}

export const useUi = create<UiState>((set) => ({
  settings: DEFAULT_SETTINGS,
  resolvedTheme: 'light',
  windowState: { isMaximized: false, isFullScreen: false },
  section: 'library',
  commandOpen: false,
  queueCount: 0,

  setSection: (section) => set({ section }),
  setCommandOpen: (commandOpen) => set({ commandOpen }),
  setResolvedTheme: (resolvedTheme) => set({ resolvedTheme }),
  setSettings: (settings) => set({ settings }),
  setWindowState: (windowState) => set({ windowState }),

  patchSettings: async (patch) => {
    const next = await window.api.invoke('settings:patch', patch)
    set({ settings: next })
  }
}))
