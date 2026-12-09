import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

interface SegmentedProps<T extends string> {
  value: T
  options: ReadonlyArray<{ value: T; label: string; icon?: ReactNode }>
  onChange: (value: T) => void
  label: string
  className?: string
}

/** Used for Theme (Light/Dark/System) and Animations (Full/Reduced/Off). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  className
}: SegmentedProps<T>): React.JSX.Element {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn('inline-flex gap-0.5 rounded-sm border border-line bg-inset p-0.5', className)}
    >
      {options.map((opt) => {
        const selected = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(opt.value)}
            className={cn(
              'inline-flex h-7 items-center gap-1.5 rounded-xs px-3 text-[0.75rem] font-medium',
              'transition-colors duration-[var(--dur-fast)]',
              selected
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink-3 hover:bg-surface/60 hover:text-ink-2'
            )}
          >
            {opt.icon}
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
}

export function Switch({ checked, onChange, label }: SwitchProps): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-5 w-9 shrink-0 rounded-[999px] border transition-colors duration-[var(--dur-fast)]',
        checked ? 'border-transparent bg-accent' : 'border-line-default bg-inset'
      )}
    >
      <span
        className={cn(
          'absolute top-0.5 size-3.5 rounded-[999px] bg-white shadow-sm',
          'transition-[left] duration-[var(--dur-fast)] ease-[var(--ease-out)]',
          checked ? 'left-[18px]' : 'left-0.5'
        )}
      />
    </button>
  )
}

/** A labelled row in Settings. Keeps every setting the same shape. */
export function SettingRow({
  title,
  description,
  children
}: {
  title: string
  description?: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-line py-3.5 last:border-b-0">
      <div className="min-w-0">
        <div className="text-[0.8125rem] font-medium text-ink">{title}</div>
        {description ? (
          <div className="mt-0.5 text-[0.75rem] leading-snug text-ink-3">{description}</div>
        ) : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}
