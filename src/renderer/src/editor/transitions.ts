import type { MessageKey } from '@/i18n'
import type { TransitionKind } from './model'

/**
 * Transitions: the looks of the two clips over time. The preview puts them on the clips' elements
 * as CSS (and the backdrop behind them), the export draws them on a canvas (`render.ts`); the same
 * looks animate the thumbnails of the transitions panel. They approximate ffmpeg's `xfade`.
 */

export const TRANSITIONS: { kind: TransitionKind; label: MessageKey }[] = [
  { kind: 'fade', label: 'videoEditor.transition.fade' },
  { kind: 'fadeblack', label: 'videoEditor.transition.fadeblack' },
  { kind: 'fadewhite', label: 'videoEditor.transition.fadewhite' },
  { kind: 'wipeleft', label: 'videoEditor.transition.wipeleft' },
  { kind: 'wiperight', label: 'videoEditor.transition.wiperight' },
  { kind: 'wipeup', label: 'videoEditor.transition.wipeup' },
  { kind: 'wipedown', label: 'videoEditor.transition.wipedown' },
  { kind: 'slideleft', label: 'videoEditor.transition.slideleft' },
  { kind: 'slideright', label: 'videoEditor.transition.slideright' },
  { kind: 'slideup', label: 'videoEditor.transition.slideup' },
  { kind: 'slidedown', label: 'videoEditor.transition.slidedown' },
  { kind: 'circleopen', label: 'videoEditor.transition.circleopen' },
  { kind: 'circleclose', label: 'videoEditor.transition.circleclose' },
]

/**
 * How one clip looks during a transition, in numbers: the preview turns it into CSS on the clip's
 * element (`applyLook`), the export into canvas operations (`render.ts`).
 */
export interface Look {
  opacity: number
  /** Shift, as a fraction of the picture's width / height. */
  tx: number
  ty: number
  /** Visible part: an inset (fractions of each side) or a centered circle (1 = reaches the corners). */
  clip: { inset: [top: number, right: number, bottom: number, left: number] } | { circle: number } | null
  z: number
}

export interface TransitionLook {
  /** The clip going away. */
  from: Look
  /** The clip coming in. */
  to: Look
  /** Shows behind both (fade through white). */
  backdrop: string
}

export const PLAIN: Look = { opacity: 1, tx: 0, ty: 0, clip: null, z: 1 }

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const pct = (v: number) => `${(v * 100).toFixed(2)}%`

/** The look of both clips at progress `p` (0 → 1) of a transition. */
export function transitionLook(kind: TransitionKind, p: number): TransitionLook {
  const q = clamp01(p)
  const from: Look = { ...PLAIN }
  const to: Look = { ...PLAIN, z: 2 }
  let backdrop = ''
  switch (kind) {
    case 'fade':
      to.opacity = q
      break
    case 'fadeblack':
    case 'fadewhite':
      // The same curves, over black or white.
      if (kind === 'fadewhite') backdrop = '#fff'
      from.opacity = clamp01(1 - q * 5)
      to.opacity = clamp01((q - 0.35) / 0.65)
      break
    case 'wipeleft':
      to.clip = { inset: [0, 0, 0, 1 - q] }
      break
    case 'wiperight':
      to.clip = { inset: [0, 1 - q, 0, 0] }
      break
    case 'wipeup':
      to.clip = { inset: [1 - q, 0, 0, 0] }
      break
    case 'wipedown':
      to.clip = { inset: [0, 0, 1 - q, 0] }
      break
    case 'slideleft':
      from.tx = -q
      to.tx = 1 - q
      break
    case 'slideright':
      from.tx = q
      to.tx = q - 1
      break
    case 'slideup':
      from.ty = -q
      to.ty = 1 - q
      break
    case 'slidedown':
      from.ty = q
      to.ty = q - 1
      break
    case 'circleopen': {
      const r = clamp01((q - 0.3) * 2.5)
      to.clip = { circle: r }
      if (r === 0) to.opacity = 0
      break
    }
    case 'circleclose': {
      const r = clamp01(1 - (q - 0.3) * 2.5)
      from.clip = { circle: r }
      from.z = 2
      to.z = 1
      if (r === 0) from.opacity = 0
      break
    }
  }
  return { from, to, backdrop }
}

function cssTransform(l: Look): string {
  if (!l.tx && !l.ty) return ''
  return l.ty ? `translateY(${pct(l.ty)})` : `translateX(${pct(l.tx)})`
}

/** `circle()` radii are relative to the diagonal / √2: the farthest corner is at 70.71 %. */
function cssClip(l: Look): string {
  if (!l.clip) return ''
  if ('circle' in l.clip) return `circle(${(l.clip.circle * 70.71).toFixed(2)}% at 50% 50%)`
  return `inset(${l.clip.inset.map(pct).join(' ')})`
}

/** Puts `look` on an element (`null`: hidden). */
export function applyLook(el: HTMLElement, look: Look | null) {
  const s = el.style
  const visible = !!look && look.opacity > 0
  s.visibility = visible ? 'visible' : ''
  s.opacity = visible && look.opacity < 1 ? String(look.opacity) : ''
  s.transform = (visible && cssTransform(look)) || ''
  s.clipPath = (visible && cssClip(look)) || ''
  s.zIndex = visible ? String(look.z) : ''
}

/** Keyframes of one side of a transition, holding still before and after it (thumbnail loops). */
export function lookKeyframes(kind: TransitionKind, side: 'from' | 'to'): Keyframe[] {
  const frames: Keyframe[] = []
  const steps = 12
  for (let i = 0; i <= steps; i++) {
    const look = transitionLook(kind, i / steps)[side]
    frames.push({
      offset: 0.15 + (0.7 * i) / steps,
      opacity: look.opacity,
      transform: cssTransform(look) || 'none',
      clipPath: cssClip(look) || 'inset(0)',
      zIndex: look.z,
    })
  }
  return [{ ...frames[0]!, offset: 0 }, ...frames, { ...frames.at(-1)!, offset: 1 }]
}
