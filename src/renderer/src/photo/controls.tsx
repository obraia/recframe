import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

/** Controls of the full-screen (always dark) editors: photo and video. */

export function HeaderButton({ label, icon: Icon, onClick, disabled, className, ...rest }: { label: string; icon: LucideIcon; onClick?: () => void; disabled?: boolean } & React.HTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      {...rest}
      // `app-no-drag` and the like must reach the button: in a window-dragging header it would not take clicks.
      className={cn('inline-flex size-9 shrink-0 items-center justify-center rounded-full text-white transition hover:bg-white/15 disabled:opacity-30', className)}
    >
      <Icon className="size-[18px]" />
    </button>
  )
}

export function Chips({ children, wide }: { children: ReactNode; wide: boolean }) {
  return <div className={cn('flex gap-2', wide ? 'flex-wrap' : 'overflow-x-auto px-4 pb-2 [scrollbar-width:none]')}>{children}</div>
}

export function ChipButton({ active, onClick, children, dot }: { active: boolean; onClick: () => void; children: ReactNode; dot?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'relative min-h-9 shrink-0 whitespace-nowrap rounded-full px-3.5 text-sm font-medium transition',
        active ? 'bg-white text-black' : 'bg-white/10 text-white hover:bg-white/20',
      )}
    >
      {children}
      {dot && <span className={cn('absolute right-1.5 top-1.5 size-1.5 rounded-full', active ? 'bg-black/70' : 'bg-accent')} />}
    </button>
  )
}

export function PanelButton({ icon: Icon, label, onClick, stacked }: { icon: LucideIcon; label: string; onClick: () => void; stacked?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      className={cn(
        'flex min-h-11 min-w-0 items-center justify-center rounded-xl bg-white/10 px-2 font-medium transition hover:bg-white/20',
        stacked ? 'min-h-14 flex-col gap-1 text-xs' : 'gap-1.5 text-sm',
      )}
    >
      <Icon className="size-4 shrink-0" />
      <span className="truncate">{label}</span>
    </button>
  )
}
