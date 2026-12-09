import { useEffect, useState, useCallback } from 'react'
import { Check, Download, X, TriangleAlert, Ban, Loader2, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import {
  formatRate,
  etaSeconds,
  progressFraction,
  isBusy,
  type ComponentId,
  type ComponentInfo,
  type ComponentsSnapshot
} from '@shared/components'
import { formatBytes } from '@shared/library'

/**
 * The list of external tools and their download state.
 *
 * Shared by the first-run wizard and Settings so there is one place that knows
 * how to render a half-finished download.
 */

export function useComponents(): {
  snapshot: ComponentsSnapshot | null
  refresh: () => Promise<void>
} {
  const [snapshot, setSnapshot] = useState<ComponentsSnapshot | null>(null)

  const refresh = useCallback(async (): Promise<void> => {
    setSnapshot(await window.api.invoke('components:snapshot'))
  }, [])

  useEffect(() => {
    void refresh()
    // Progress is pushed from main several times a second. Patching the single
    // changed component rather than refetching the snapshot keeps this cheap.
    const off = window.api.on('components:changed', ({ id, state }) => {
      setSnapshot((current) => {
        if (!current) return current
        const components = current.components.map((c) => (c.id === id ? { ...c, state } : c))
        return {
          ...current,
          components,
          readyToWork: components.filter((c) => c.required).every((c) => c.state.status === 'ready'),
          totalRemainingBytes: components
            .filter((c) => c.state.status !== 'ready' && c.state.status !== 'blocked')
            .reduce((sum, c) => sum + c.approxBytes, 0)
        }
      })
    })
    return off
  }, [refresh])

  return { snapshot, refresh }
}

function formatEta(seconds: number | null): string {
  if (seconds === null) return ''
  if (seconds < 60) return `${seconds}s left`
  const minutes = Math.round(seconds / 60)
  return `${minutes} min left`
}

function StateLine({ info }: { info: ComponentInfo }): React.JSX.Element {
  const { state } = info

  switch (state.status) {
    case 'ready':
      return (
        <span className="inline-flex items-center gap-1.5 text-[0.75rem] text-success">
          <Check size={13} />
          {state.version || 'Installed'}
        </span>
      )
    case 'queued':
      return <span className="text-[0.75rem] text-ink-3">Waiting…</span>
    case 'downloading': {
      const rate = formatRate(state.bytesPerSecond)
      const eta = formatEta(etaSeconds(state))
      return (
        <span className="text-[0.75rem] text-ink-3">
          {formatBytes(state.receivedBytes)}
          {state.totalBytes ? ` of ${formatBytes(state.totalBytes)}` : ''}
          {rate ? ` · ${rate}` : ''}
          {eta ? ` · ${eta}` : ''}
        </span>
      )
    }
    case 'verifying':
      return <span className="text-[0.75rem] text-ink-3">Checking the download…</span>
    case 'installing':
      return <span className="text-[0.75rem] text-ink-3">Installing…</span>
    case 'blocked':
      return (
        <span className="inline-flex items-start gap-1.5 text-[0.75rem] leading-snug text-warning">
          <Ban size={13} className="mt-0.5 shrink-0" />
          {state.reason}
        </span>
      )
    case 'failed':
      return (
        <span className="inline-flex items-start gap-1.5 text-[0.75rem] leading-snug text-danger">
          <TriangleAlert size={13} className="mt-0.5 shrink-0" />
          {state.reason}
        </span>
      )
    default:
      return (
        <span className="text-[0.75rem] text-ink-3">
          {formatBytes(info.approxBytes)} download
        </span>
      )
  }
}

function ProgressBar({ fraction }: { fraction: number | null }): React.JSX.Element {
  return (
    <div className="mt-2 h-1 overflow-hidden rounded-full bg-inset">
      <div
        className={cn(
          'h-full rounded-full bg-accent transition-[width] duration-200',
          fraction === null && 'w-1/3 animate-pulse'
        )}
        style={fraction === null ? undefined : { width: `${Math.round(fraction * 100)}%` }}
      />
    </div>
  )
}

export function ComponentList({
  components,
  onChanged
}: {
  components: ComponentInfo[]
  onChanged?: () => void
}): React.JSX.Element {
  const act = async (fn: () => Promise<unknown>): Promise<void> => {
    await fn()
    onChanged?.()
  }

  return (
    <div className="space-y-2">
      {components.map((info) => {
        const busy = isBusy(info.state)
        const fraction = progressFraction(info.state)

        return (
          <div key={info.id} className="rounded-md border border-line bg-surface p-3">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-[0.8125rem] font-medium text-ink">{info.name}</span>
                  {!info.required ? (
                    <span className="text-[0.6875rem] text-ink-3">optional</span>
                  ) : null}
                </div>
                <p className="mt-0.5 text-[0.75rem] leading-snug text-ink-3">{info.purpose}</p>
                <div className="mt-1.5">
                  <StateLine info={info} />
                </div>
              </div>

              <div className="shrink-0">
                {info.state.status === 'ready' ? null : busy ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<X size={13} />}
                    onClick={() => void act(() => window.api.invoke('components:cancel', { id: info.id }))}
                  >
                    Stop
                  </Button>
                ) : info.state.status === 'blocked' ? null : (
                  <Button
                    size="sm"
                    icon={
                      info.state.status === 'failed' ? <RotateCcw size={13} /> : <Download size={13} />
                    }
                    onClick={() => void act(() => window.api.invoke('components:install', { id: info.id }))}
                  >
                    {info.state.status === 'failed' ? 'Retry' : 'Get'}
                  </Button>
                )}
              </div>
            </div>

            {busy ? <ProgressBar fraction={fraction} /> : null}
          </div>
        )
      })}
    </div>
  )
}

export function InstallAllButton({
  snapshot,
  onDone,
  label = 'Download all'
}: {
  snapshot: ComponentsSnapshot
  onDone?: () => void
  label?: string
}): React.JSX.Element | null {
  const [running, setRunning] = useState(false)
  const anyBusy = snapshot.components.some((c) => isBusy(c.state))
  const pending = snapshot.components.filter(
    (c) => c.state.status !== 'ready' && c.state.status !== 'blocked'
  )

  if (pending.length === 0) return null

  const start = async (): Promise<void> => {
    setRunning(true)
    try {
      await window.api.invoke('components:install-all')
      onDone?.()
    } finally {
      setRunning(false)
    }
  }

  return (
    <Button
      variant="primary"
      disabled={running || anyBusy}
      icon={running || anyBusy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
      onClick={() => void start()}
    >
      {running || anyBusy ? 'Downloading…' : `${label} (${formatBytes(snapshot.totalRemainingBytes)})`}
    </Button>
  )
}

export type { ComponentId }
