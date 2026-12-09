import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { useMotionAllowed } from '@/lib/appearance'

export function ProgressRing({
  value,
  size = 16,
  className
}: {
  /** 0–1, or undefined for indeterminate. */
  value?: number
  size?: number
  className?: string
}): React.JSX.Element {
  const motionOk = useMotionAllowed()
  const r = (size - 3) / 2
  const c = 2 * Math.PI * r
  const indeterminate = value === undefined
  const offset = indeterminate ? c * 0.72 : c * (1 - Math.min(Math.max(value, 0), 1))

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={cn(indeterminate && motionOk && 'animate-spin', className)}
      style={indeterminate && motionOk ? { animationDuration: '1.2s' } : undefined}
      role="progressbar"
      aria-valuenow={indeterminate ? undefined : Math.round((value ?? 0) * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--border-default)"
        strokeWidth={2}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--accent)"
        strokeWidth={2}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={offset}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: 'stroke-dashoffset var(--dur-normal) var(--ease-out)' }}
      />
    </svg>
  )
}

export function Skeleton({ className }: { className?: string }): React.JSX.Element {
  const motionOk = useMotionAllowed()
  return (
    <div
      className={cn('rounded-sm bg-surface-2', motionOk && 'animate-pulse', className)}
      aria-hidden="true"
    />
  )
}

interface EmptyStateProps {
  /** Placement ② from the design spec: the Floating Card 3D moment goes here. */
  visual?: ReactNode
  headline: string
  body?: string
  action?: ReactNode
}

export function EmptyState({
  visual,
  headline,
  body,
  action
}: EmptyStateProps): React.JSX.Element {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 px-8 text-center">
      {visual}
      <div className="space-y-1.5">
        <h2 className="font-display text-[1.625rem] leading-tight tracking-[-0.015em] text-ink">
          {headline}
        </h2>
        {body ? <p className="max-w-sm text-[0.8125rem] text-ink-3">{body}</p> : null}
      </div>
      {action ? <div className="flex gap-2">{action}</div> : null}
    </div>
  )
}

/**
 * Placement ② — the Floating Card.
 *
 * This is the CSS 3D stand-in that ships in Phase 0. Phase 10 swaps the inner
 * element for the React Three Fiber scene behind the same capability gate; the
 * layout and size stay identical so nothing shifts.
 */
export function FloatingCard({ tone = 'blush' }: { tone?: 'blush' | 'mauve' | 'terra' }): React.JSX.Element {
  const motionOk = useMotionAllowed()
  const fill = {
    blush: 'var(--terra-200)',
    mauve: 'var(--cocoa-400)',
    terra: 'var(--terra-300)'
  }[tone]

  return (
    <div className="grid h-28 w-28 place-items-center" style={{ perspective: '900px' }}>
      <div
        className="h-20 w-[3.75rem] rounded-md border border-line"
        style={{
          background: fill,
          boxShadow: 'var(--shadow-lg)',
          transform: motionOk
            ? 'rotateX(10deg) rotateY(-16deg) translateZ(0)'
            : 'rotateX(6deg) rotateY(-8deg)',
          transition: 'transform var(--dur-slow) var(--ease-brand)'
        }}
      />
    </div>
  )
}
