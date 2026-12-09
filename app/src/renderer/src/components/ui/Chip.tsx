import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

interface ChipProps {
  children: ReactNode
  /** 'suggested' renders the dashed, un-accepted state used for AI tags. */
  tone?: 'default' | 'active' | 'suggested'
  onRemove?: () => void
  onClick?: () => void
  className?: string
}

/**
 * The visual distinction between an accepted tag and a suggested one is the
 * whole "AI never damages the library" principle made visible. If the user
 * cannot see which tags are theirs, they will not trust any of them.
 */
export function Chip({
  children,
  tone = 'default',
  onRemove,
  onClick,
  className
}: ChipProps): React.JSX.Element {
  const tones = {
    default: 'bg-surface-2 text-ink-2 border-line',
    active: 'bg-accent-soft text-ink-accent border-transparent hover:bg-accent-soft-hover',
    suggested: 'bg-transparent text-ink-3 border-line-strong border-dashed'
  }

  const Tag = onClick ? 'button' : 'span'

  return (
    <Tag
      {...(onClick ? { type: 'button' as const, onClick } : {})}
      className={cn(
        'inline-flex h-6 items-center gap-1.5 rounded-[999px] border px-2.5',
        'text-[0.6875rem] font-medium whitespace-nowrap',
        'transition-colors duration-[var(--dur-fast)]',
        tones[tone],
        className
      )}
    >
      {children}
      {onRemove ? (
        <button
          type="button"
          aria-label="Remove"
          onClick={(e) => {
            e.stopPropagation()
            onRemove()
          }}
          className="-mr-1 inline-flex size-4 items-center justify-center rounded-[999px] opacity-60 hover:bg-black/10 hover:opacity-100"
        >
          <X size={10} strokeWidth={2.5} />
        </button>
      ) : null}
    </Tag>
  )
}

export function Badge({
  children,
  className
}: {
  children: ReactNode
  className?: string
}): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex h-[18px] items-center rounded-xs px-1.5',
        'font-mono text-[0.625rem] font-medium tabular-nums',
        'bg-black/55 text-white backdrop-blur-sm',
        className
      )}
    >
      {children}
    </span>
  )
}
