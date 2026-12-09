import { useEffect } from 'react'
import { TitleBar } from '@/components/shell/TitleBar'
import { Sidebar } from '@/components/shell/Sidebar'
import { CommandPalette } from '@/components/shell/CommandPalette'
import { Library } from '@/views/Library'
import { Settings } from '@/views/Settings'
import { Frames, Favorites, Collections, Boards } from '@/views/Placeholders'
import { useAppearanceSync } from '@/lib/appearance'
import { useUi, type SectionId } from '@/lib/store'

const VIEWS: Record<SectionId, () => React.JSX.Element> = {
  library: Library,
  frames: Frames,
  favorites: Favorites,
  collections: Collections,
  boards: Boards,
  settings: Settings
}

const SECTION_KEYS: Record<string, SectionId> = {
  '1': 'library',
  '2': 'frames',
  '3': 'favorites',
  '4': 'collections',
  '5': 'boards',
  '6': 'settings'
}

/**
 * Global shortcuts.
 *
 * Phase 4 moves these into the same registry the command palette reads, so a
 * shortcut and its command can never disagree. Keeping them here for now is
 * fine; keeping two lists later is not.
 */
function useGlobalShortcuts(): void {
  const setSection = useUi((s) => s.setSection)
  const setCommandOpen = useUi((s) => s.setCommandOpen)
  const patchSettings = useUi((s) => s.patchSettings)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null
      const typing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable === true

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCommandOpen(true)
        return
      }

      if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault()
        void patchSettings({ sidebarCollapsed: !useUi.getState().settings.sidebarCollapsed })
        return
      }

      if (typing) return

      const section = SECTION_KEYS[e.key]
      if (section && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        setSection(section)
      }
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setSection, setCommandOpen, patchSettings])
}

export function App(): React.JSX.Element {
  useAppearanceSync()
  useGlobalShortcuts()

  const section = useUi((s) => s.section)
  const View = VIEWS[section]

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-app">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main className="min-w-0 flex-1 bg-app">
          <View />
        </main>
      </div>
      <CommandPalette />
    </div>
  )
}
