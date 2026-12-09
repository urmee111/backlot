import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/cn'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
type Size = 'sm' | 'md' | 'lg'

const variants: Record<Variant, string> = {
  primary: 'bg-accent text-on-accent hover:bg-accent-hover active:bg-accent-active border-transparent',
  secondary: 'bg-surface text-ink border-line-default hover:bg-surface-2 hover:border-line-strong',
  ghost: 'bg-transparent text-ink-2 border-transparent hover:bg-surface-2 hover:text-ink',
  danger: 'bg-transparent text-danger border-line-default hover:bg-danger-soft hover:border-danger'
}

const sizes: Record<Size, string> = {
  sm: 'h-7 px-2.5 text-[0.75rem] gap-1.5 rounded-sm',
  md: 'h-8 px-3 text-[0.8125rem] gap-2 rounded-sm',
  lg: 'h-10 px-4 text-[0.875rem] gap-2 rounded-md'
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  icon?: ReactNode
  trailing?: ReactNode
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  trailing,
  className,
  children,
  ...rest
}: ButtonProps): React.JSX.Element {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex items-center justify-center border font-medium whitespace-nowrap',
        'transition-[background-color,border-color,color] duration-[var(--dur-fast)] ease-[var(--ease-out)]',
        'active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45',
        variants[variant],
        sizes[size],
        className
      )}
      {...rest}
    >
      {icon}
      {children}
      {trailing}
    </button>
  )
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  label: string
}

/** Icon-only buttons always carry a label — it becomes the accessible name. */
export function IconButton({
  variant = 'ghost',
  size = 'md',
  label,
  className,
  children,
  ...rest
}: IconButtonProps): React.JSX.Element {
  const square = { sm: 'size-7 rounded-sm', md: 'size-8 rounded-sm', lg: 'size-10 rounded-md' }[size]
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex items-center justify-center border',
        'transition-[background-color,border-color,color] duration-[var(--dur-fast)] ease-[var(--ease-out)]',
        'active:scale-[0.96] disabled:pointer-events-none disabled:opacity-45',
        variants[variant],
        square,
        className
      )}
      {...rest}
    >
      {children}
    </button>
  )
}
