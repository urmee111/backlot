import { useState } from 'react'
import { Star, Check } from 'lucide-react'
import { cn } from '@/lib/cn'
import { Badge } from '@/components/ui/Chip'
import { ProgressRing } from '@/components/ui/Feedback'
import { useMotionAllowed } from '@/lib/appearance'

export interface DemoItem {
  id: number
  title: string
  source: string
  brand?: string
  duration?: string
  color: string
  analysing?: boolean
  favorite?: boolean
}

/**
 * The library card.
 *
 * Note the colour discipline: the only accent-coloured pixels are the
 * selection ring. Badges are neutral glass over a scrim, never accent — accent
 * on a card means "selected" and nothing else, or selection stops being
 * legible in a grid full of thumbnails.
 *
 * `color` stands in for `item.dominant_color`, extracted at ingest and used as
 * the card background before the thumbnail loads, so the grid fades in as a
 * soft colour field rather than a wall of grey boxes.
 */
export function MediaCard({
  item,
  selected,
  onSelect
}: {
  item: DemoItem
  selected: boolean
  onSelect: (id: number, additive: boolean) => void
}): React.JSX.Element {
  const motionOk = useMotionAllowed()
  const [hover, setHover] = useState(false)

  return (
    <button
      type="button"
      onClick={(e) => onSelect(item.id, e.ctrlKey || e.metaKey || e.shiftKey)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      aria-pressed={selected}
      className={cn(
        'group relative overflow-hidden rounded-md border bg-surface text-left',
        'transition-[transform,box-shadow,border-color] duration-[var(--dur-fast)] ease-[var(--ease-out)]',
        selected
          ? 'border-accent shadow-md ring-1 ring-accent'
          : 'border-line shadow-sm hover:border-line-default hover:shadow-lg',
        motionOk && 'hover:-translate-y-[3px]'
      )}
    >
      <div className="media-dim relative aspect-video w-full" style={{ background: item.color }}>
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2"
          style={{ background: 'var(--media-scrim-bottom)' }}
        />

        <div className="absolute inset-x-1.5 bottom-1.5 flex items-center justify-between">
          <Badge>{item.source}</Badge>
          {item.duration ? <Badge>{item.duration}</Badge> : null}
        </div>

        {item.analysing ? (
          <div className="absolute top-1.5 right-1.5 rounded-[999px] bg-black/45 p-1 backdrop-blur-sm">
            <ProgressRing size={13} />
          </div>
        ) : null}

        <div
          className={cn(
            'absolute top-1.5 left-1.5 flex items-center gap-1 transition-opacity duration-[var(--dur-fast)]',
            selected || item.favorite || hover ? 'opacity-100' : 'opacity-0'
          )}
        >
          <span
            className={cn(
              'grid size-5 place-items-center rounded-xs border',
              selected
                ? 'border-accent bg-accent text-on-accent'
                : 'border-white/50 bg-black/35 text-transparent backdrop-blur-sm'
            )}
          >
            <Check size={11} strokeWidth={3} />
          </span>
          {item.favorite ? (
            <span className="grid size-5 place-items-center rounded-xs bg-black/45 text-white backdrop-blur-sm">
              <Star size={11} fill="currentColor" />
            </span>
          ) : null}
        </div>
      </div>

      <div className="px-2.5 py-2">
        <div className="line-clamp-2 text-[0.8125rem] leading-snug text-ink">{item.title}</div>
        <div className="mt-0.5 text-[0.75rem] text-ink-3">
          {item.brand ? `${item.brand} · ` : ''}
          {item.analysing ? 'Analysing…' : '3 days ago'}
        </div>
      </div>
    </button>
  )
}
