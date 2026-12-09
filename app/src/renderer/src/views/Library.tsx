import { useMemo, useState } from 'react'
import { Plus, SlidersHorizontal, Video, Monitor } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Chip } from '@/components/ui/Chip'
import { MediaCard, type DemoItem } from '@/components/MediaCard'
import { useUi } from '@/lib/store'

/**
 * Phase 0 stand-in for the real grid.
 *
 * Phase 4 replaces the fixed array with a virtualised TanStack Virtual grid fed
 * by `v_library` over IPC, and the chips below with the real filter bar whose
 * state is serialised into the route. The card, the density switch and the
 * colour discipline are already final.
 */

const SOURCES = ['Instagram', 'YouTube', 'Pinterest', 'Vimeo', 'Dribbble'] as const
const SWATCHES = [
  'var(--cocoa-400)',
  'var(--terra-300)',
  'var(--terra-200)',
  'var(--cocoa-700)',
  'var(--terra-400)',
  'var(--cocoa-300)',
  'var(--cocoa-800)',
  'var(--terra-100)'
]
const TITLES = [
  'Nike Air — launch spot',
  'Kinetic type study',
  'Product render, soft light',
  'Night city colour grade',
  'Stop motion packaging',
  'UI micro-interactions reel',
  'Drone opening shot',
  'Grain and halation test',
  'Minimal brand system',
  'Liquid transition pack',
  'Editorial layout in motion',
  'Neon typography loop'
]

function makeItems(): DemoItem[] {
  return Array.from({ length: 18 }, (_, i) => ({
    id: i,
    title: TITLES[i % TITLES.length] as string,
    source: SOURCES[i % SOURCES.length] as string,
    brand: i % 3 === 0 ? 'Nike' : i % 4 === 0 ? 'Apple' : undefined,
    duration: i % 5 === 0 ? undefined : `0:${String(12 + ((i * 7) % 45)).padStart(2, '0')}`,
    color: SWATCHES[i % SWATCHES.length] as string,
    analysing: i === 2 || i === 7,
    favorite: i % 6 === 1
  }))
}

const DENSITY_MIN: Record<string, string> = {
  comfortable: '280px',
  default: '216px',
  compact: '164px'
}

export function Library(): React.JSX.Element {
  const items = useMemo(makeItems, [])
  const density = useUi((s) => s.settings.density)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [filters, setFilters] = useState<string[]>(['Instagram', 'motion graphics'])

  const select = (id: number, additive: boolean): void => {
    setSelected((prev) => {
      const next = new Set(additive ? prev : [])
      if (prev.has(id) && additive) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4">
        <h1 className="text-[0.9375rem] font-medium text-ink">Library</h1>
        <span className="text-[0.75rem] text-ink-3">{items.length} items</span>

        <div className="flex-1" />

        <Button size="sm" icon={<Video size={13} />} disabled>
          Record
        </Button>
        <Button size="sm" variant="primary" icon={<Plus size={13} />} disabled>
          Add
        </Button>
      </div>

      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4">
        <Button size="sm" variant="ghost" icon={<SlidersHorizontal size={13} />}>
          Filters
        </Button>
        <div className="h-4 w-px bg-line" />
        {filters.map((f) => (
          <Chip key={f} tone="active" onRemove={() => setFilters((p) => p.filter((x) => x !== f))}>
            {f}
          </Chip>
        ))}
        <Chip tone="suggested">3D render</Chip>

        <div className="flex-1" />

        {selected.size > 0 ? (
          <>
            <span className="text-[0.75rem] text-ink-2">{selected.size} selected</span>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
          </>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div
          className="grid gap-4"
          style={{
            gridTemplateColumns: `repeat(auto-fill, minmax(${DENSITY_MIN[density] ?? '216px'}, 1fr))`
          }}
        >
          {items.map((item) => (
            <MediaCard
              key={item.id}
              item={item}
              selected={selected.has(item.id)}
              onSelect={select}
            />
          ))}
        </div>

        <p className="mt-6 flex items-center justify-center gap-2 text-[0.75rem] text-ink-3">
          <Monitor size={13} />
          Phase 0 placeholder data — Phase 4 swaps this for the virtualised grid
        </p>
      </div>
    </div>
  )
}
