import { useUi, type SectionId } from './store'

/**
 * One registry. Every later phase pushes its own commands in here rather than
 * inventing a parallel menu, so Ctrl+K stays the single fastest path through
 * the app.
 */

export interface Command {
  id: string
  label: string
  group: 'Navigate' | 'Add' | 'View' | 'Library' | 'Help'
  keywords?: string
  shortcut?: string
  run: () => void
}

const sections: Array<{ id: SectionId; label: string; shortcut: string }> = [
  { id: 'library', label: 'Library', shortcut: '1' },
  { id: 'frames', label: 'Frames', shortcut: '2' },
  { id: 'favorites', label: 'Favorites', shortcut: '3' },
  { id: 'collections', label: 'Collections', shortcut: '4' },
  { id: 'boards', label: 'Boards', shortcut: '5' },
  { id: 'settings', label: 'Settings', shortcut: '6' }
]

export function buildCommands(): Command[] {
  const { setSection, patchSettings, settings } = useUi.getState()

  const nav: Command[] = sections.map((s) => ({
    id: `go.${s.id}`,
    label: `Go to ${s.label}`,
    group: 'Navigate',
    keywords: s.id,
    shortcut: s.shortcut,
    run: () => setSection(s.id)
  }))

  const view: Command[] = [
    {
      id: 'view.theme.light',
      label: 'Theme: Light',
      group: 'View',
      keywords: 'appearance colour color',
      run: () => void patchSettings({ theme: 'light' })
    },
    {
      id: 'view.theme.dark',
      label: 'Theme: Dark',
      group: 'View',
      keywords: 'appearance colour color night',
      run: () => void patchSettings({ theme: 'dark' })
    },
    {
      id: 'view.theme.system',
      label: 'Theme: Follow system',
      group: 'View',
      keywords: 'appearance auto os',
      run: () => void patchSettings({ theme: 'system' })
    },
    {
      id: 'view.sidebar',
      label: settings.sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar',
      group: 'View',
      shortcut: 'Ctrl+\\',
      run: () => void patchSettings({ sidebarCollapsed: !settings.sidebarCollapsed })
    }
  ]

  // Phase 2 registers 'Add from URL', 'Record screen'; Phase 4 'New collection';
  // Phase 8 'New board'. Stubs are shown disabled rather than hidden so the
  // shape of the finished app is visible from the start.
  return [...nav, ...view]
}
