import { Check, ChevronDown } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ComponentType, type KeyboardEvent } from 'react'
import { cn } from '@/lib/cn'

export type SelectOption<V extends string> = {
  value: V
  label: string
  /** Muted text after the label, in the list only. */
  hint?: string
}

/**
 * A compact dropdown in the style of the header and panels, in place of the native `<select>`
 * (whose menu ignores the app's theme). It works with the keyboard like a listbox: arrows, Home,
 * End, Enter, Escape and type-ahead.
 *
 * The list is positioned under the button, inside the HTML. The recorded page is a native view
 * drawn over the HTML, so place the select where its list does not reach the page.
 */
export function Select<V extends string>({
  value,
  options,
  onChange,
  label,
  icon: Icon,
  disabled,
  align = 'start',
  className,
}: {
  value: V
  options: SelectOption<V>[]
  onChange: (value: V) => void
  /** Accessible name (also the tooltip). */
  label: string
  icon?: ComponentType<{ className?: string }>
  disabled?: boolean
  /** Which edge of the button the list lines up with. */
  align?: 'start' | 'end'
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const typed = useRef({ text: '', at: 0 })
  const id = useId()
  const selected = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  )

  useEffect(() => {
    if (!open) return
    const onBlur = () => setOpen(false)
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [open])

  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])

  const show = () => {
    setActive(selected)
    setOpen(true)
  }
  const pick = (i: number) => {
    setOpen(false)
    button.current?.focus()
    const option = options[i]
    if (option && option.value !== value) onChange(option.value)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    const last = options.length - 1
    const move = (i: number) => {
      e.preventDefault()
      if (open) setActive(Math.min(last, Math.max(0, i)))
      else show()
    }
    switch (e.key) {
      case 'ArrowDown':
        return move(active + 1)
      case 'ArrowUp':
        return move(active - 1)
      case 'Home':
        return open && move(0)
      case 'End':
        return open && move(last)
      case 'Enter':
      case ' ':
        e.preventDefault()
        return open ? pick(active) : show()
      case 'Escape':
        if (open) {
          e.preventDefault()
          e.stopPropagation()
          setOpen(false)
        }
        return
      case 'Tab':
        return setOpen(false)
    }
    // Type-ahead: jump to the first option starting with what was typed in the last second.
    if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const now = performance.now()
      typed.current = { text: (now - typed.current.at < 1000 ? typed.current.text : '') + e.key.toLowerCase(), at: now }
      const i = options.findIndex((o) => o.label.toLowerCase().startsWith(typed.current.text))
      const match = options[i]
      if (match) {
        e.preventDefault()
        if (open) setActive(i)
        else if (match.value !== value) onChange(match.value)
      }
    }
  }

  return (
    <div ref={root} className={cn('app-no-drag relative', className)}>
      <button
        ref={button}
        type="button"
        title={label}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        className={cn(
          'app-no-drag flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] text-muted outline-none transition hover:bg-white/5 hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/60 disabled:pointer-events-none disabled:opacity-40',
          open && 'bg-white/10 text-fg',
        )}
      >
        {Icon && <Icon className="size-3.5 shrink-0" />}
        <span className="truncate">{options[selected]?.label}</span>
        <ChevronDown className={cn('size-3 shrink-0 opacity-70 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        // Clicks on a window-drag area (the header) never reach the page, so a document listener
        // cannot see them. This transparent layer covers the window, drag areas included, while
        // the list is open, and closes it.
        <div className="app-no-drag fixed inset-0 z-40" onPointerDown={() => setOpen(false)} />
      )}
      {open && (
        <div
          id={`${id}-list`}
          role="listbox"
          aria-label={label}
          className={cn(
            'app-no-drag absolute top-full z-50 mt-1.5 min-w-full w-max max-w-64 rounded-lg border border-line bg-elevated p-1 shadow-[0_12px_32px_rgba(0,0,0,0.45)] [animation:sg-pop-in_120ms_ease-out]',
            align === 'end' ? 'right-0 origin-top-right' : 'left-0 origin-top-left',
          )}
        >
          {options.map((o, i) => (
            <div
              key={o.value}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === selected}
              onPointerMove={() => setActive(i)}
              onClick={() => pick(i)}
              className={cn(
                'flex h-8 cursor-default items-center gap-2 rounded-md pl-2 pr-3 text-[13px] text-fg',
                i === active && 'bg-white/[0.07]',
              )}
            >
              <Check className={cn('size-3.5 shrink-0 text-accent', i !== selected && 'invisible')} />
              <span className="whitespace-nowrap">{o.label}</span>
              {o.hint && <span className="ml-auto whitespace-nowrap pl-3 text-xs text-muted">{o.hint}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
