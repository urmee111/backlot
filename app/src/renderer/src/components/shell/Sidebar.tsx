import {
  LayoutGrid,
  Image,
  Star,
  FolderTree,
  LayoutDashboard,
  Settings as SettingsIcon,
  PanelLeftClose,
  PanelLeftOpen
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useUi, type SectionId } from '@/lib/store'
import { cn } from '@/lib/cn'
import { ProgressRing } from '@/components/ui/Feedback'

/**
 * Nav order deliberately matches the established pattern for this product
 * category (Library / Frames / Favorites / Collections / Boards / Settings) —
 * it is a sensible IA and the target audience may already know it.
 */
const NAV: Array<{ id: SectionId; label: string; icon: LucideIcon; key: string }> = [
  { id: 'library', label: 'Library', icon: LayoutGrid, key: '1' },
  { id: 'frames', label: 'Frames', icon: Image, key: '2' },
  { id: 'favorites', label: 'Favorites', icon: Star, key: '3' },
  { id: 'collections', label: 'Collections', icon: FolderTree, key: '4' },
  { id: 'boards', label: 'Boards', icon: LayoutDashboard, key: '5' }
]

export function Sidebar(): React.JSX.Element {
  const section = useUi((s) => s.section)
  const setSection = useUi((s) => s.setSection)
  const collapsed = useUi((s) => s.settings.sidebarCollapsed)
  const patchSettings = useUi((s) => s.patchSettings)
  const queueCount = useUi((s) => s.queueCount)

  const item = (
    id: SectionId,
    label: string,
    Icon: LucideIcon,
    shortcut?: string
  ): React.JSX.Element => {
    const active = section === id
    return (
      <button
        key={id}
        type="button"
        onClick={() => setSection(id)}
        aria-current={active ? 'page' : undefined}
        title={collapsed ? label : undefined}
        className={cn(
          'group flex h-8 items-center gap-2.5 rounded-sm px-2 text-[0.8125rem]',
          'transition-colors duration-[var(--dur-fast)]',
          collapsed && 'justify-center px-0',
          active
            ? 'bg-accent-soft font-medium text-ink-accent'
            : 'text-ink-2 hover:bg-surface-2 hover:text-ink'
        )}
      >
        <Icon size={15} className="shrink-0" />
        {!collapsed && (
          <>
            <span className="flex-1 text-left">{label}</span>
            {shortcut ? (
              <kbd className="font-mono text-[0.625rem] text-ink-3 opacity-0 group-hover:opacity-100">
                {shortcut}
              </kbd>
            ) : null}
          </>
        )}
      </button>
    )
  }

  return (
    <nav
      className={cn(
        'flex shrink-0 flex-col border-r border-line bg-sidebar p-2',
        'transition-[width] duration-[var(--dur-normal)] ease-[var(--ease-brand)]',
        collapsed ? 'w-[64px]' : 'w-[248px]'
      )}
    >
      <div className="flex flex-col gap-0.5">{NAV.map((n) => item(n.id, n.label, n.icon, n.key))}</div>

      <div className="my-2 h-px bg-line" />

      <div className="flex flex-col gap-0.5">
        {item('settings', 'Settings', SettingsIcon, '6')}
      </div>

      <div className="flex-1" />

      {/* The queue pill — the app's heartbeat. Phase 2 wires it to the real
          job queue; it should always be visible. */}
      <button
        type="button"
        className={cn(
          'flex h-9 items-center gap-2.5 rounded-sm border border-line px-2',
          'bg-surface text-[0.75rem] text-ink-2',
          'transition-colors duration-[var(--dur-fast)] hover:border-line-strong',
          collapsed && 'justify-center px-0'
        )}
        title={queueCount > 0 ? `${queueCount} jobs running` : 'Queue is idle'}
      >
        <ProgressRing value={queueCount > 0 ? undefined : 1} size={14} />
        {!collapsed && (
          <span className="flex-1 text-left">
            {queueCount > 0 ? `${queueCount} in queue` : 'Queue idle'}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => void patchSettings({ sidebarCollapsed: !collapsed })}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        title={`${collapsed ? 'Expand' : 'Collapse'} sidebar — Ctrl+\\`}
        className={cn(
          'mt-1 flex h-8 items-center gap-2.5 rounded-sm px-2 text-[0.75rem] text-ink-3',
          'transition-colors duration-[var(--dur-fast)] hover:bg-surface-2 hover:text-ink-2',
          collapsed && 'justify-center px-0'
        )}
      >
        {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
        {!collapsed && <span>Collapse</span>}
      </button>
    </nav>
  )
}
