import { useRef, useState, type PointerEvent } from 'react'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { constrainCrop, type Crop, type Size } from './model'

type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se'

interface Props {
  /** Display size of the whole frame (CSS px). */
  box: Size
  /** Frame size (photo pixels after the quarter turns). */
  frame: Size
  crop: Crop
  angle: number
  /** Locked aspect ratio (w/h) or free. */
  aspect: number | null
  onChange: (crop: Crop, tag: string) => void
  onEnd: () => void
}

/** Smallest crop side, in CSS px. */
const MIN_PX = 48
const KEY_STEP = 4

/** Crop rectangle over the frame: drag inside to move, drag corners (and edges when free) to resize. */
export function CropOverlay({ box, frame, crop, angle, aspect, onChange, onEnd }: Props) {
  const k = box.w / frame.w
  const drag = useRef<{ id: number; handle: Handle; x: number; y: number; start: Crop; last: Crop } | null>(null)
  const seq = useRef(0)
  const [active, setActive] = useState(false)

  const left = (crop.cx - crop.w / 2 + frame.w / 2) * k
  const top = (crop.cy - crop.h / 2 + frame.h / 2) * k
  const width = crop.w * k
  const height = crop.h * k

  const resize = (h: Handle, s: Crop, dx: number, dy: number): Crop => {
    const min = MIN_PX / k
    let l = s.cx - s.w / 2
    let r = s.cx + s.w / 2
    let tp = s.cy - s.h / 2
    let b = s.cy + s.h / 2
    if (h.includes('w')) l = Math.min(l + dx, r - min)
    if (h.includes('e')) r = Math.max(r + dx, l + min)
    if (h.includes('n')) tp = Math.min(tp + dy, b - min)
    if (h.includes('s')) b = Math.max(b + dy, tp + min)
    if (aspect && h.length === 2) {
      // Keep the ratio: follow whichever side changed more, anchored at the opposite corner.
      let w = r - l
      let hh = b - tp
      if (w / aspect > hh) hh = w / aspect
      else w = hh * aspect
      if (h.includes('w')) l = r - w
      else r = l + w
      if (h.includes('n')) tp = b - hh
      else b = tp + hh
    }
    return { cx: (l + r) / 2, cy: (tp + b) / 2, w: r - l, h: b - tp }
  }

  const apply = (target: Crop, from: Crop, handle: Handle): Crop => {
    // A ratio-locked corner has one degree of freedom (scale around the opposite corner): stop at the largest fit.
    if (aspect && handle.length === 2) return constrainCrop(from, target, frame, angle)
    // Otherwise settle each axis separately, so a side already at the photo's edge doesn't freeze the
    // other one while the pointer keeps going past the image.
    const x = constrainCrop(from, { ...from, cx: target.cx, w: target.w }, frame, angle)
    return constrainCrop(x, { ...x, cy: target.cy, h: target.h }, frame, angle)
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-handle]')
    if (!el || e.button !== 0 || drag.current) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id: e.pointerId, handle: el.dataset.handle as Handle, x: e.clientX, y: e.clientY, start: crop, last: crop }
    seq.current++
    setActive(true)
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const dx = (e.clientX - d.x) / k
    const dy = (e.clientY - d.y) / k
    const target = d.handle === 'move' ? { ...d.start, cx: d.start.cx + dx, cy: d.start.cy + dy } : resize(d.handle, d.start, dx, dy)
    const next = apply(target, d.last, d.handle)
    d.last = next
    onChange(next, `crop:${seq.current}`)
  }
  const end = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== e.pointerId) return
    drag.current = null
    setActive(false)
    onEnd()
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = (e.shiftKey ? KEY_STEP * 5 : KEY_STEP) / k
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    const m = moves[e.key]
    if (!m) return
    e.preventDefault()
    e.stopPropagation()
    onChange(apply({ ...crop, cx: crop.cx + m[0], cy: crop.cy + m[1] }, crop, 'move'), 'crop:key')
  }

  const corner = (h: Handle, cls: string) => (
    <div data-handle={h} className={cn('absolute z-10 size-11', cls, h === 'nw' || h === 'se' ? 'cursor-nwse-resize' : 'cursor-nesw-resize')}>
      <span
        className={cn(
          'pointer-events-none absolute size-5 border-white',
          h.includes('n') ? 'top-[18px] border-t-[3px]' : 'bottom-[18px] border-b-[3px]',
          h.includes('w') ? 'left-[18px] border-l-[3px]' : 'right-[18px] border-r-[3px]',
        )}
      />
    </div>
  )
  const edge = (h: Handle, cls: string) => (
    <div data-handle={h} className={cn('absolute z-10 grid place-items-center', cls)}>
      <span className={cn('pointer-events-none rounded-full bg-white', h === 'n' || h === 's' ? 'h-[3px] w-6' : 'h-6 w-[3px]')} />
    </div>
  )

  return (
    <div
      className="absolute inset-0 touch-none select-none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
    >
      {/* Dim everything outside the crop. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 bg-black/55" style={{ height: Math.max(0, top) }} />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/55" style={{ top: top + height }} />
      <div className="pointer-events-none absolute left-0 bg-black/55" style={{ top, height, width: Math.max(0, left) }} />
      <div className="pointer-events-none absolute right-0 bg-black/55" style={{ top, height, left: left + width }} />
      <div
        data-handle="move"
        role="group"
        tabIndex={0}
        aria-label={t('editor.cropArea')}
        onKeyDown={onKeyDown}
        onKeyUp={() => onEnd()}
        className="absolute cursor-move outline-none ring-white/60 focus-visible:ring-2"
        style={{ left, top, width, height }}
      >
        <div className="pointer-events-none absolute inset-0 border border-white/80" />
        <div className={cn('pointer-events-none absolute inset-0 transition-opacity', active ? 'opacity-100' : 'opacity-40')}>
          <div className="absolute inset-y-0 left-1/3 w-px bg-white/50" />
          <div className="absolute inset-y-0 left-2/3 w-px bg-white/50" />
          <div className="absolute inset-x-0 top-1/3 h-px bg-white/50" />
          <div className="absolute inset-x-0 top-2/3 h-px bg-white/50" />
        </div>
        {corner('nw', '-left-[20px] -top-[20px]')}
        {corner('ne', '-right-[20px] -top-[20px]')}
        {corner('sw', '-bottom-[20px] -left-[20px]')}
        {corner('se', '-bottom-[20px] -right-[20px]')}
        {!aspect && (
          <>
            {edge('n', 'inset-x-8 -top-4 h-8 cursor-ns-resize')}
            {edge('s', 'inset-x-8 -bottom-4 h-8 cursor-ns-resize')}
            {edge('w', 'inset-y-8 -left-4 w-8 cursor-ew-resize')}
            {edge('e', 'inset-y-8 -right-4 w-8 cursor-ew-resize')}
          </>
        )}
      </div>
    </div>
  )
}
