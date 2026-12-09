import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, CornerDownLeft } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useUi } from '@/lib/store'
import { buildCommands, type Command } from '@/lib/commands'
import { useMotionAllowed } from '@/lib/appearance'
import { cn } from '@/lib/cn'

function score(cmd: Command, query: string): number {
  if (!query) return 1
  const haystack = `${cmd.label} ${cmd.group} ${cmd.keywords ?? ''}`.toLowerCase()
  const q = query.toLowerCase()
  if (haystack.includes(q)) return 2
  // Cheap subsequence match so "gtb" finds "Go to Boards".
  let i = 0
  for (const ch of haystack) if (ch === q[i]) i++
  return i === q.length ? 1 : 0
}

export function CommandPalette(): React.JSX.Element {
  const open = useUi((s) => s.commandOpen)
  const setOpen = useUi((s) => s.setCommandOpen)
  const motionOk = useMotionAllowed()
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const results = useMemo(() => {
    if (!open) return []
    return buildCommands()
      .map((c) => ({ c, s: score(c, query) }))
      .filter((r) => r.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((r) => r.c)
  }, [open, query])

  useEffect(() => {
    if (open) {
      setQuery('')
      setIndex(0)
      requestAnimationFrame(() => inputRef.current?.focus())
    }
  }, [open])

  useEffect(() => {
    setIndex(0)
  }, [query])

  const run = (cmd: Command | undefined): void => {
    if (!cmd) return
    cmd.run()
    setOpen(false)
  }

  const groups = results.reduce<Record<string, Command[]>>((acc, c) => {
    ;(acc[c.group] ??= []).push(c)
    return acc
  }, {})

  let flat = -1

  // AnimatePresence must stay mounted across the open/closed change, or the
  // exit animation has nothing to animate out of.
  return (
    <AnimatePresence>
      {open ? (
      <motion.div
        key="palette"
        className="absolute inset-0 z-[90] flex items-start justify-center bg-scrim pt-[18vh]"
        initial={motionOk ? { opacity: 0 } : false}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        onClick={() => setOpen(false)}
      >
        <motion.div
          className="w-full max-w-lg overflow-hidden rounded-lg border border-line-default bg-surface shadow-xl"
          initial={motionOk ? { opacity: 0, y: -8, scale: 0.98 } : false}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8, scale: 0.98 }}
          transition={{ duration: 0.22 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex h-12 items-center gap-2.5 border-b border-line px-4">
            <Search size={15} className="text-ink-3" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search commands…"
              className="flex-1 bg-transparent text-[0.875rem] text-ink outline-none placeholder:text-ink-3"
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setIndex((i) => Math.min(i + 1, results.length - 1))
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  setIndex((i) => Math.max(i - 1, 0))
                } else if (e.key === 'Enter') {
                  e.preventDefault()
                  run(results[index])
                } else if (e.key === 'Escape') {
                  setOpen(false)
                }
              }}
            />
          </div>

          <div className="max-h-[340px] overflow-y-auto p-1.5">
            {results.length === 0 ? (
              <div className="px-3 py-8 text-center text-[0.8125rem] text-ink-3">
                Nothing for “{query}”
              </div>
            ) : (
              Object.entries(groups).map(([group, cmds]) => (
                <div key={group} className="mb-1 last:mb-0">
                  <div className="px-2.5 py-1.5 text-[0.625rem] font-medium tracking-wide text-ink-3 uppercase">
                    {group}
                  </div>
                  {cmds.map((cmd) => {
                    flat += 1
                    const active = flat === index
                    return (
                      <button
                        key={cmd.id}
                        type="button"
                        onMouseEnter={() => setIndex(results.indexOf(cmd))}
                        onClick={() => run(cmd)}
                        className={cn(
                          'flex h-8 w-full items-center gap-2 rounded-sm px-2.5 text-[0.8125rem]',
                          active ? 'bg-accent-soft text-ink-accent' : 'text-ink-2'
                        )}
                      >
                        <span className="flex-1 text-left">{cmd.label}</span>
                        {cmd.shortcut ? (
                          <kbd className="font-mono text-[0.625rem] text-ink-3">{cmd.shortcut}</kbd>
                        ) : null}
                        {active ? <CornerDownLeft size={12} className="opacity-60" /> : null}
                      </button>
                    )
                  })}
                </div>
              ))
            )}
          </div>
        </motion.div>
      </motion.div>
      ) : null}
    </AnimatePresence>
  )
}
