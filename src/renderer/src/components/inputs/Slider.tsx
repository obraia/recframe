import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { cn } from '@/lib/cn'

interface Props {
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
  label: string
  /** Spoken (and shown in the drag bubble) instead of the raw number. */
  valueText?: (value: number) => string
  /** Show a dot for every step (for short discrete ranges). */
  marks?: boolean
  /** Show `valueText` above the thumb while dragging. */
  bubble?: boolean
  className?: string
  /** Colors for the always-dark video controls. */
  tone?: 'default' | 'overlay'
  /** The fill starts here instead of at `min` (e.g. 0 for a −100…100 adjustment). */
  origin?: number
}

const decimals = (n: number) => (String(n).split('.')[1] ?? '').length

/** Range slider that matches the app (replaces `<input type="range">`). */
export function Slider({ value, min, max, step = 1, onChange, label, valueText, marks, bubble, className, tone = 'default', origin }: Props) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  const span = max - min || 1
  const pct = ((Math.min(max, Math.max(min, value)) - min) / span) * 100
  const originPct = origin === undefined ? 0 : ((Math.min(max, Math.max(min, origin)) - min) / span) * 100
  const text = valueText?.(value) ?? String(value)

  const snap = (v: number) => {
    const s = Math.round((v - min) / step) * step + min
    return Number(Math.min(max, Math.max(min, s)).toFixed(decimals(step)))
  }
  const set = (v: number) => {
    const next = snap(v)
    if (next !== value) onChange(next)
  }
  const fromPointer = (clientX: number) => {
    const r = trackRef.current?.getBoundingClientRect()
    if (r) set(min + ((clientX - r.left) / r.width) * span)
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.querySelector<HTMLElement>('[role="slider"]')?.focus({ preventScroll: true })
    setDragging(true)
    fromPointer(e.clientX)
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    const big = Math.max(step, snap(min + span / 10) - min)
    const keys: Record<string, number> = {
      ArrowRight: value + step,
      ArrowUp: value + step,
      ArrowLeft: value - step,
      ArrowDown: value - step,
      PageUp: value + big,
      PageDown: value - big,
      Home: min,
      End: max,
    }
    const next = keys[e.key]
    if (next === undefined) return
    // Handled here, so arrow keys don't also reach page-level shortcuts (e.g. the viewer).
    e.preventDefault()
    e.stopPropagation()
    set(next)
  }

  const steps = marks ? Math.round(span / step) : 0
  const overlay = tone === 'overlay'

  return (
    <div
      className={cn('relative flex h-11 cursor-pointer touch-pan-y items-center', className)}
      onPointerDown={onPointerDown}
      onPointerMove={(e) => dragging && fromPointer(e.clientX)}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onLostPointerCapture={() => setDragging(false)}
    >
      <div ref={trackRef} className={cn('relative h-1.5 w-full rounded-full', overlay ? 'bg-white/30' : 'bg-line')}>
        <div className={cn('absolute inset-y-0 rounded-full', overlay ? 'bg-white' : 'bg-accent')} style={{ left: `${Math.min(pct, originPct)}%`, width: `${Math.abs(pct - originPct)}%` }} />
        {steps > 1 &&
          steps <= 20 &&
          Array.from({ length: steps - 1 }, (_, i) => {
            const at = ((i + 1) / steps) * 100
            return (
              <span
                key={i}
                className={cn('absolute top-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-full', at <= pct ? 'bg-accent-fg/60' : 'bg-muted/60')}
                style={{ left: `${at}%` }}
              />
            )
          })}
        <div
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={valueText ? text : undefined}
          onKeyDown={onKeyDown}
          className={cn(
            'absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-md outline-none transition-transform',
            overlay ? 'focus-visible:ring-2 focus-visible:ring-white/60' : 'border-2 border-accent focus-visible:ring-4 focus-visible:ring-accent/30',
            dragging && 'scale-110',
          )}
          style={{ left: `${pct}%` }}
        >
          {bubble && dragging && (
            <span className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-fg px-2 py-1 text-xs font-medium text-bg shadow-lg">
              {text}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
