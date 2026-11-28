import type { CursorAsset, InputEvent } from '@shared/types'

/**
 * The cursor and click effects drawn over a recording. The capture has no cursor of its own: it is
 * redrawn from the log of what the user did (`events.json`), bigger and smoothed if wanted, with a
 * ripple on every click (or a touch mark on mobile recordings). The preview and the export call the
 * same `drawCursor`, so what is seen is what is exported.
 */

export interface CursorStyle {
  /** Draw the pointer (desktop recordings) or the touch marks (mobile ones). */
  show: boolean
  /** Size relative to a normal pointer. */
  size: number
  /** 0 = follows the recorded position exactly, 1 = very smooth. */
  smoothing: number
  /** Ripple where the user clicks/taps. */
  clicks: boolean
  /** Ripple color. */
  color: string
}

export const DEFAULT_CURSOR: CursorStyle = { show: true, size: 1.6, smoothing: 0.5, clicks: true, color: '#3b82f6' }

export const CURSOR_COLORS = ['#3b82f6', '#f43f5e', '#f59e0b', '#22c55e', '#a855f7', '#ffffff'] as const

/** Samples per second of the precomputed path. */
const RATE = 120
const RIPPLE_S = 0.55
/** Pointer arrow, tip at (0, 0), about 19 units tall (≈ CSS pixels at size 1). */
const ARROW = 'M0 0 L0 16.6 L4.3 12.6 L7.1 19.1 L9.9 17.9 L7.1 11.5 L12.6 11.5 Z'
let arrowPath: Path2D | null = null

export interface CursorTrack {
  /** Smoothed position, 0..1 of the page, sampled at `RATE` from `start`. */
  xs: Float32Array
  ys: Float32Array
  start: number
  /** Presses: where, when, and when released (`up` = Infinity while held). */
  presses: { t: number; up: number; x: number; y: number; touch: boolean }[]
  touch: boolean
  /** The pointer the page asked for over time (CSS keywords), sorted. */
  kinds: { t: number; kind: string }[]
}

// --- Pointer pictures --------------------------------------------------------------------------------

const pictures = new Map<string, { asset: CursorAsset; img: HTMLImageElement }>()

/**
 * Loads the pictures of the pointers used in these recordings (the system's own on macOS), before
 * drawing: `drawCursor` is synchronous and falls back to a plain arrow for missing ones.
 */
export async function loadCursorPictures(eventLists: InputEvent[][]): Promise<void> {
  const kinds = new Set(['default'])
  for (const list of eventLists) for (const e of list) if (e.type === 'cursor') kinds.add(e.kind)
  const missing = [...kinds].filter((k) => !pictures.has(k) && k !== 'none')
  if (!missing.length) return
  const assets = await window.recorder.cursors.get(missing)
  await Promise.all(
    Object.values(assets).map(async (asset) => {
      const img = new Image()
      img.src = asset.url
      try {
        await img.decode()
        pictures.set(asset.kind, { asset, img })
      } catch {
        // Drawn as the plain arrow.
      }
    }),
  )
}

function kindAt(track: CursorTrack, t: number): string {
  let kind = 'default'
  for (const k of track.kinds) {
    if (k.t > t) break
    kind = k.kind
  }
  return kind
}

const cache = new WeakMap<InputEvent[], Map<number, CursorTrack>>()

/**
 * The cursor path of a recording for a smoothing amount (cached). `mobile`: a phone recording,
 * drawn as touches whatever the input was (mouse events unless the touch conversion was on).
 */
export function cursorTrack(events: InputEvent[], smoothing: number, mobile = false): CursorTrack | null {
  const key = Math.round(smoothing * 100) * 2 + (mobile ? 1 : 0)
  let byKey = cache.get(events)
  if (!byKey) cache.set(events, (byKey = new Map()))
  const hit = byKey.get(key)
  if (hit) return hit
  const track = build(events, smoothing, mobile)
  if (track) byKey.set(key, track)
  return track
}

function build(events: InputEvent[], smoothing: number, mobile: boolean): CursorTrack | null {
  const points = events.filter((e): e is Extract<InputEvent, { x: number }> => 'x' in e && e.type !== 'wheel')
  if (!points.length) return null
  const start = points[0]!.t
  const end = points.at(-1)!.t + 2
  const n = Math.max(1, Math.ceil((end - start) * RATE))
  const xs = new Float32Array(n)
  const ys = new Float32Array(n)
  // Critically damped spring towards the recorded position (exact step: stable at any rate).
  const omega = 2 * Math.PI * (30 - 26 * Math.min(1, Math.max(0, smoothing)))
  const dt = 1 / RATE
  let x = points[0]!.x
  let y = points[0]!.y
  let vx = 0
  let vy = 0
  let j = 0
  for (let i = 0; i < n; i++) {
    const t = start + i * dt
    while (j + 1 < points.length && points[j + 1]!.t <= t) j++
    const target = points[j]!
    if (smoothing <= 0.001) {
      x = target.x
      y = target.y
    } else {
      ;[x, vx] = spring(x, vx, target.x, omega, dt)
      ;[y, vy] = spring(y, vy, target.y, omega, dt)
    }
    xs[i] = x
    ys[i] = y
  }
  const presses: CursorTrack['presses'] = []
  for (const e of events) {
    if (e.type === 'down') presses.push({ t: e.t, up: Infinity, x: e.x, y: e.y, touch: e.touch })
    else if (e.type === 'up') {
      const open = presses.findLast((p) => p.up === Infinity)
      if (open) open.up = e.t
    }
  }
  const touch = mobile || (presses.length > 0 && presses.every((p) => p.touch))
  const kinds = events.filter((e): e is Extract<InputEvent, { type: 'cursor' }> => e.type === 'cursor').map((e) => ({ t: e.t, kind: e.kind }))
  return { xs, ys, start, presses, touch, kinds }
}

function spring(x: number, v: number, target: number, w: number, dt: number): [number, number] {
  const y0 = x - target
  const e = Math.exp(-w * dt)
  const c = v + w * y0
  return [target + (y0 + c * dt) * e, (v - w * c * dt) * e]
}

function positionAt(track: CursorTrack, t: number): { x: number; y: number } | null {
  if (t < track.start) return null
  const f = (t - track.start) * RATE
  const i = Math.min(track.xs.length - 1, Math.floor(f))
  const k = Math.min(1, f - i)
  const i2 = Math.min(track.xs.length - 1, i + 1)
  return { x: track.xs[i]! + (track.xs[i2]! - track.xs[i]!) * k, y: track.ys[i]! + (track.ys[i2]! - track.ys[i]!) * k }
}

const easeOut = (p: number) => 1 - (1 - p) ** 3

/**
 * Draws the cursor at source time `t` of a recording whose picture fills `rect` (in the context's
 * current coordinates). `unit` = context pixels per page CSS pixel.
 */
export function drawCursor(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  track: CursorTrack | null,
  style: CursorStyle,
  t: number,
  rect: { x: number; y: number; w: number; h: number },
  unit: number,
) {
  if (!track || (!style.show && !style.clicks)) return
  const u = unit * style.size
  ctx.save()
  ctx.beginPath()
  ctx.rect(rect.x, rect.y, rect.w, rect.h)
  ctx.clip()

  if (style.clicks) {
    for (const p of track.presses) {
      if (p.t > t || t - p.t > RIPPLE_S) continue
      const q = (t - p.t) / RIPPLE_S
      const cx = rect.x + p.x * rect.w
      const cy = rect.y + p.y * rect.h
      const r = (5 + 20 * easeOut(q)) * u
      ctx.globalAlpha = (1 - q) * 0.9
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.fillStyle = style.color
      ctx.globalAlpha = (1 - q) * 0.25
      ctx.fill()
      ctx.globalAlpha = (1 - q) * 0.95
      ctx.lineWidth = 2.5 * u
      ctx.strokeStyle = style.color
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  }

  if (style.show) {
    if (track.touch) {
      // A finger mark while pressed.
      const held = track.presses.find((p) => p.t <= t && t < p.up)
      const pos = held && positionAt(track, t)
      if (held && pos) {
        const cx = rect.x + pos.x * rect.w
        const cy = rect.y + pos.y * rect.h
        const grow = easeOut(Math.min(1, (t - held.t) / 0.12))
        ctx.beginPath()
        ctx.arc(cx, cy, 13 * u * (0.7 + 0.3 * grow), 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(255,255,255,0.45)'
        ctx.fill()
        ctx.lineWidth = 1.5 * u
        ctx.strokeStyle = 'rgba(0,0,0,0.35)'
        ctx.stroke()
      }
    } else {
      const pos = positionAt(track, t)
      const kind = kindAt(track, t)
      if (pos && kind !== 'none') {
        const pressed = track.presses.some((p) => p.t <= t && t < p.up)
        const k = u * (pressed ? 0.88 : 1)
        ctx.translate(rect.x + pos.x * rect.w, rect.y + pos.y * rect.h)
        ctx.scale(k, k)
        // The system's shadow (blur 2, 1 down), in device pixels.
        ctx.shadowColor = 'rgba(0,0,0,0.45)'
        ctx.shadowBlur = 2 * k
        ctx.shadowOffsetY = 1 * k
        const pic = pictures.get(kind) ?? pictures.get('default')
        if (pic) {
          const { asset, img } = pic
          const frame = asset.frames > 1 && asset.delay > 0 ? Math.floor(t / asset.delay) % asset.frames : 0
          const sh = img.naturalHeight / asset.frames
          ctx.drawImage(img, 0, frame * sh, img.naturalWidth, sh, -asset.hotX, -asset.hotY, asset.width, asset.height)
        } else {
          arrowPath ??= new Path2D(ARROW)
          ctx.lineJoin = 'round'
          ctx.lineWidth = 2.2
          ctx.strokeStyle = '#fff'
          ctx.stroke(arrowPath)
          ctx.shadowColor = 'transparent'
          ctx.fillStyle = '#000'
          ctx.fill(arrowPath)
        }
      }
    }
  }
  ctx.restore()
}
