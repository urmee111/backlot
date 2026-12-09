import type { InputHTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/cn'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  icon?: ReactNode
  trailing?: ReactNode
}

export function Input({ icon, trailing, className, ...rest }: InputProps): React.JSX.Element {
  return (
    <div
      className={cn(
        'group flex h-8 items-center gap-2 rounded-sm border border-line-default bg-inset px-2.5',
        'transition-colors duration-[var(--dur-fast)] focus-within:border-focus',
        className
      )}
    >
      {icon ? <span className="shrink-0 text-ink-3">{icon}</span> : null}
      <input
        className="min-w-0 flex-1 bg-transparent text-[0.8125rem] text-ink outline-none placeholder:text-ink-3"
        {...rest}
      />
      {trailing}
    </div>
  )
}
