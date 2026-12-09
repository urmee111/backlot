import { Minus, Square, Copy, X, Search } from 'lucide-react'
import { useUi } from '@/lib/store'
import { cn } from '@/lib/cn'

/**
 * Custom title bar for the frameless window.
 *
 * `-webkit-app-region: drag` makes an area draggable; every interactive child
 * must opt back out with `no-drag` or it becomes unclickable. That is the one
 * thing that always catches people out with frameless Electron windows.
 */

function WindowButton({
  label,
  onClick,
  danger,
  children
}: {
  label: string
  onClick: () => void
  danger?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cn(
        'titlebar-nodrag inline-grid h-[52px] w-[46px] place-items-center text-ink-2',
        'transition-colors duration-[var(--dur-instant)]',
        danger ? 'hover:bg-danger hover:text-white' : 'hover:bg-surface-2 hover:text-ink'
      )}
    >
      {children}
    </button>
  )
}

export function TitleBar(): React.JSX.Element {
  const isMaximized = useUi((s) => s.windowState.isMaximized)
  const setCommandOpen = useUi((s) => s.setCommandOpen)

  return (
    <header
      className="titlebar-drag flex h-[52px] shrink-0 items-center border-b border-line bg-sidebar pl-3"
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
    >
      <div className="flex items-center gap-2">
        <div className="size-2.5 rounded-[999px] bg-accent" aria-hidden="true" />
        <span className="text-[0.8125rem] font-medium text-ink">Backlot</span>
      </div>

      <div className="flex flex-1 justify-center px-8">
        <button
          type="button"
          onClick={() => setCommandOpen(true)}
          className={cn(
            'titlebar-nodrag flex h-7 w-full max-w-md items-center gap-2 rounded-sm',
            'border border-line-default bg-inset px-2.5 text-[0.75rem] text-ink-3',
            'transition-colors duration-[var(--dur-fast)] hover:border-line-strong hover:text-ink-2'
          )}
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          <Search size={13} />
          <span>Search or jump to…</span>
          <kbd className="ml-auto font-mono text-[0.625rem] tracking-wide opacity-70">Ctrl K</kbd>
        </button>
      </div>

      <div className="flex" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
        <WindowButton label="Minimize" onClick={() => void window.api.invoke('window:minimize')}>
          <Minus size={14} />
        </WindowButton>
        <WindowButton
          label={isMaximized ? 'Restore' : 'Maximize'}
          onClick={() => void window.api.invoke('window:toggle-maximize')}
        >
          {isMaximized ? <Copy size={12} /> : <Square size={12} />}
        </WindowButton>
        <WindowButton label="Close" danger onClick={() => void window.api.invoke('window:close')}>
          <X size={15} />
        </WindowButton>
      </div>
    </header>
  )
}
