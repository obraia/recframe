import { Loader2 } from 'lucide-react'
import type { ButtonHTMLAttributes, ComponentType, ReactNode, Ref } from 'react'
import { cn } from '@/lib/cn'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'

const variants: Record<Variant, string> = {
  primary: 'bg-accent text-accent-fg hover:brightness-110',
  secondary: 'bg-surface-2 text-fg hover:bg-elevated border border-line',
  ghost: 'text-fg hover:bg-surface-2',
  danger: 'bg-danger text-white hover:brightness-110',
}

const sizes = {
  md: 'min-h-11 px-4 text-sm',
  sm: 'h-8 px-3.5 text-[13px]',
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading,
  icon: Icon,
  className,
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant
  size?: keyof typeof sizes
  loading?: boolean
  icon?: ComponentType<{ className?: string }>
}) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || loading}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full font-medium transition disabled:opacity-50',
        sizes[size],
        variants[variant],
        className,
      )}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : Icon ? <Icon className="size-4" /> : null}
      {children}
    </button>
  )
}

export function IconButton({
  label,
  icon: Icon,
  className,
  active,
  iconClassName,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string
  icon: ComponentType<{ className?: string }>
  active?: boolean
  iconClassName?: string
  ref?: Ref<HTMLButtonElement>
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={cn(
        'inline-flex size-11 shrink-0 items-center justify-center rounded-full transition hover:bg-black/10 disabled:opacity-40 dark:hover:bg-white/10',
        active && 'text-accent',
        className,
      )}
    >
      <Icon className={cn('size-5', iconClassName)} />
    </button>
  )
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('size-6 animate-spin text-muted', className)} aria-label="…" />
}

export function Chip({ active, children, onClick }: { active: boolean; children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'min-h-9 shrink-0 rounded-full border px-3.5 text-sm font-medium transition',
        active ? 'border-transparent bg-accent text-accent-fg' : 'border-line text-fg hover:bg-surface-2',
      )}
    >
      {children}
    </button>
  )
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="inline-flex min-h-11 min-w-11 items-center justify-center"
    >
      <span className={cn('relative h-6 w-10 rounded-full transition', checked ? 'bg-accent' : 'bg-line')}>
        <span
          className={cn('absolute top-0.5 size-5 rounded-full bg-white shadow transition-all', checked ? 'left-[18px]' : 'left-0.5')}
        />
      </span>
    </button>
  )
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('rounded-2xl border border-line bg-surface', className)}>{children}</div>
}

/** Row of a popover menu (see inputs/Popover). */
export function MenuItem({ icon: Icon, label, onClick, danger }: { icon: ComponentType<{ className?: string }>; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn('flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left hover:bg-surface-2 desk:min-h-10 desk:rounded-lg desk:text-sm', danger && 'text-danger')}
    >
      <Icon className="size-5 shrink-0 text-muted desk:size-4" />
      {label}
    </button>
  )
}
