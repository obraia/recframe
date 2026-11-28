import type { MessageKey } from '@/i18n'

/**
 * Edit model. Everything is non-destructive: the editor keeps an `EditState` and renders it on the
 * GPU (see ./renderer.ts) for the preview and once more at full resolution when saving.
 *
 * Geometry, in the order it is applied to the (EXIF-oriented) source photo:
 *   quarter turns (`rot`, counter-clockwise) → horizontal mirror (`flip`) → straighten (`angle`,
 *   degrees, clockwise) → crop.
 * The "frame" is the photo after the quarter turns (W×H or H×W). The crop is an axis-aligned
 * rectangle in frame pixels, centered coordinates (0,0 = frame center); it always stays inside the
 * straightened photo.
 */

export type AdjustKey =
  | 'exposure'
  | 'brightness'
  | 'contrast'
  | 'highlights'
  | 'shadows'
  | 'whites'
  | 'blacks'
  | 'saturation'
  | 'vibrance'
  | 'warmth'
  | 'tint'
  | 'clarity'
  | 'sharpness'
  | 'vignette'
  | 'grain'
  | 'fade'

export type Adjustments = Record<AdjustKey, number>

export interface AdjustDef {
  key: AdjustKey
  label: MessageKey
  min: number
  max: number
}

export interface AdjustGroup {
  label: MessageKey
  items: AdjustDef[]
}

const bi = (key: AdjustKey, label: MessageKey): AdjustDef => ({ key, label, min: -100, max: 100 })
const uni = (key: AdjustKey, label: MessageKey): AdjustDef => ({ key, label, min: 0, max: 100 })

export const ADJUST_GROUPS: AdjustGroup[] = [
  {
    label: 'editor.groupLight',
    items: [
      bi('exposure', 'editor.adj.exposure'),
      bi('brightness', 'editor.adj.brightness'),
      bi('contrast', 'editor.adj.contrast'),
      bi('highlights', 'editor.adj.highlights'),
      bi('shadows', 'editor.adj.shadows'),
      bi('whites', 'editor.adj.whites'),
      bi('blacks', 'editor.adj.blacks'),
    ],
  },
  {
    label: 'editor.groupColor',
    items: [
      bi('saturation', 'editor.adj.saturation'),
      bi('vibrance', 'editor.adj.vibrance'),
      bi('warmth', 'editor.adj.warmth'),
      bi('tint', 'editor.adj.tint'),
    ],
  },
  {
    label: 'editor.groupDetail',
    items: [
      bi('clarity', 'editor.adj.clarity'),
      uni('sharpness', 'editor.adj.sharpness'),
      bi('vignette', 'editor.adj.vignette'),
      uni('grain', 'editor.adj.grain'),
      uni('fade', 'editor.adj.fade'),
    ],
  },
]

export const ADJUSTMENTS: AdjustDef[] = ADJUST_GROUPS.flatMap((g) => g.items)

export const NO_ADJUSTMENTS: Adjustments = Object.fromEntries(ADJUSTMENTS.map((a) => [a.key, 0])) as Adjustments

/** Split toning: colors added to the shadows / highlights (0..1 RGB offsets around gray). */
export interface Toning {
  shadows: [number, number, number]
  highlights: [number, number, number]
}

export interface FilterDef {
  id: string
  label: MessageKey
  adjust: Partial<Adjustments>
  /** Black and white. */
  mono?: boolean
  toning?: Toning
}

export const FILTERS: FilterDef[] = [
  { id: 'vivid', label: 'editor.filter.vivid', adjust: { saturation: 22, vibrance: 25, contrast: 14, clarity: 10 } },
  { id: 'warm', label: 'editor.filter.warm', adjust: { warmth: 35, saturation: 6, exposure: 4 } },
  { id: 'cool', label: 'editor.filter.cool', adjust: { warmth: -32, tint: 6, contrast: 6 } },
  { id: 'pastel', label: 'editor.filter.pastel', adjust: { brightness: 14, saturation: -22, fade: 30, contrast: -12 } },
  {
    id: 'vintage',
    label: 'editor.filter.vintage',
    adjust: { fade: 38, saturation: -25, warmth: 22, vignette: 30, contrast: 8 },
    toning: { shadows: [0.02, 0.04, 0.1], highlights: [0.12, 0.07, -0.02] },
  },
  { id: 'drama', label: 'editor.filter.drama', adjust: { contrast: 38, clarity: 45, saturation: -12, vignette: 28, blacks: -15, highlights: -25 } },
  {
    id: 'cinema',
    label: 'editor.filter.cinema',
    adjust: { contrast: 18, saturation: -8, highlights: -15, fade: 10 },
    toning: { shadows: [-0.04, 0.05, 0.1], highlights: [0.12, 0.05, -0.06] },
  },
  { id: 'faded', label: 'editor.filter.faded', adjust: { fade: 55, contrast: -18, saturation: -12 } },
  { id: 'mono', label: 'editor.filter.mono', adjust: { contrast: 8 }, mono: true },
  { id: 'noir', label: 'editor.filter.noir', adjust: { contrast: 45, blacks: -25, clarity: 25, vignette: 25 }, mono: true },
  {
    id: 'sepia',
    label: 'editor.filter.sepia',
    adjust: { fade: 15, contrast: 6 },
    mono: true,
    toning: { shadows: [0.1, 0.04, -0.06], highlights: [0.14, 0.08, -0.04] },
  },
]

export interface Crop {
  cx: number
  cy: number
  w: number
  h: number
}

export interface EditState {
  /** Quarter turns counter-clockwise, 0..3. */
  rot: number
  flip: boolean
  /** Straighten, degrees clockwise, -45..45. */
  angle: number
  crop: Crop
  /** Chosen aspect ratio (w/h), `null` = free. Kept so the crop handles keep honouring it. */
  aspect: number | null
  adjust: Adjustments
  filter: string | null
  /** Filter strength 0..100. */
  filterAmount: number
}

export interface Size {
  w: number
  h: number
}

export function initialState(src: Size): EditState {
  return {
    rot: 0,
    flip: false,
    angle: 0,
    crop: { cx: 0, cy: 0, w: src.w, h: src.h },
    aspect: null,
    adjust: { ...NO_ADJUSTMENTS },
    filter: null,
    filterAmount: 100,
  }
}

/** Size of the frame (photo after the quarter turns). */
export function frameSize(src: Size, rot: number): Size {
  return rot % 2 ? { w: src.h, h: src.w } : { w: src.w, h: src.h }
}

export function isIdentity(s: EditState, src: Size): boolean {
  const f = frameSize(src, s.rot)
  return (
    s.rot === 0 &&
    !s.flip &&
    s.angle === 0 &&
    Math.abs(s.crop.cx) < 0.5 &&
    Math.abs(s.crop.cy) < 0.5 &&
    Math.abs(s.crop.w - f.w) < 1 &&
    Math.abs(s.crop.h - f.h) < 1 &&
    !s.filter &&
    ADJUSTMENTS.every((a) => s.adjust[a.key] === 0)
  )
}

export function geometryChanged(s: EditState, src: Size): boolean {
  return !isIdentity({ ...s, adjust: NO_ADJUSTMENTS, filter: null }, src)
}

export function getFilter(id: string | null): FilterDef | undefined {
  return id ? FILTERS.find((f) => f.id === id) : undefined
}

/** What the shader gets: user adjustments plus the filter scaled by its strength (−1..1 each). */
export interface Effective {
  adjust: Adjustments
  mono: number
  toning: Toning | null
  toningAmount: number
}

export function effective(s: Pick<EditState, 'adjust' | 'filter' | 'filterAmount'>): Effective {
  const f = getFilter(s.filter)
  const k = f ? s.filterAmount / 100 : 0
  const adjust = { ...NO_ADJUSTMENTS }
  for (const a of ADJUSTMENTS) {
    const v = s.adjust[a.key] + (f?.adjust[a.key] ?? 0) * k
    adjust[a.key] = Math.min(a.max, Math.max(a.min, v)) / 100
  }
  return { adjust, mono: f?.mono ? k : 0, toning: f?.toning ?? null, toningAmount: k }
}

// --- Geometry ----------------------------------------------------------------------------------------

export const ASPECTS: { id: string; label: MessageKey | null; text?: string; ratio: number | 'original' | null }[] = [
  { id: 'free', label: 'editor.aspectFree', ratio: null },
  { id: 'original', label: 'editor.aspectOriginal', ratio: 'original' },
  { id: '1:1', label: 'editor.aspectSquare', ratio: 1 },
  { id: '4:3', label: null, text: '4:3', ratio: 4 / 3 },
  { id: '3:4', label: null, text: '3:4', ratio: 3 / 4 },
  { id: '3:2', label: null, text: '3:2', ratio: 3 / 2 },
  { id: '2:3', label: null, text: '2:3', ratio: 2 / 3 },
  { id: '16:9', label: null, text: '16:9', ratio: 16 / 9 },
  { id: '9:16', label: null, text: '9:16', ratio: 9 / 16 },
]

const rad = (deg: number) => (deg * Math.PI) / 180

/** Is the crop inside the frame after straightening by `angle`? (small tolerance) */
export function cropFits(c: Crop, frame: Size, angle: number): boolean {
  const a = rad(-angle)
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  const hw = frame.w / 2 + 0.01
  const hh = frame.h / 2 + 0.01
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    const x = c.cx + (sx * c.w) / 2
    const y = c.cy + (sy * c.h) / 2
    // Back into the un-straightened photo: rotate by −angle.
    const px = x * cos - y * sin
    const py = x * sin + y * cos
    if (Math.abs(px) > hw || Math.abs(py) > hh) return false
  }
  return true
}

const MIN_CROP = 24

/** Shrinks (around its center, moving the center inwards if needed) until the crop fits. */
export function fitCrop(c: Crop, frame: Size, angle: number): Crop {
  if (cropFits(c, frame, angle)) return c
  // Move the center towards the middle until a tiny crop around it fits.
  let center = { cx: c.cx, cy: c.cy }
  const tiny = (cx: number, cy: number) => ({ cx, cy, w: MIN_CROP, h: MIN_CROP * (c.h / c.w) })
  if (!cropFits(tiny(c.cx, c.cy), frame, angle)) {
    let lo = 0
    let hi = 1
    for (let i = 0; i < 30; i++) {
      const m = (lo + hi) / 2
      if (cropFits(tiny(c.cx * m, c.cy * m), frame, angle)) lo = m
      else hi = m
    }
    center = { cx: c.cx * lo, cy: c.cy * lo }
  }
  let lo = 0
  let hi = 1
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2
    if (cropFits({ ...center, w: c.w * m, h: c.h * m }, frame, angle)) lo = m
    else hi = m
  }
  return { ...center, w: Math.max(1, c.w * lo), h: Math.max(1, c.h * lo) }
}

/** Largest crop of ratio `aspect` (w/h, or free when null) inside the straightened frame. */
export function maxCrop(frame: Size, angle: number, aspect: number | null): Crop {
  const r = aspect ?? frame.w / frame.h
  const w = Math.min(frame.w, frame.h * r)
  return fitCrop({ cx: 0, cy: 0, w, h: w / r }, frame, angle)
}

/** Moves/resizes from `from` towards `to`, stopping at the last position that still fits. */
export function constrainCrop(from: Crop, to: Crop, frame: Size, angle: number): Crop {
  if (cropFits(to, frame, angle)) return to
  let lo = 0
  let hi = 1
  const lerp = (m: number): Crop => ({
    cx: from.cx + (to.cx - from.cx) * m,
    cy: from.cy + (to.cy - from.cy) * m,
    w: from.w + (to.w - from.w) * m,
    h: from.h + (to.h - from.h) * m,
  })
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2
    if (cropFits(lerp(m), frame, angle)) lo = m
    else hi = m
  }
  return lerp(lo)
}

/** Rotates the whole result 90° counter-clockwise. */
export function rotateLeft(s: EditState): EditState {
  const { cx, cy, w, h } = s.crop
  return {
    ...s,
    // A mirrored photo turns the other way in source terms.
    rot: (s.rot + (s.flip ? 3 : 1)) % 4,
    crop: { cx: cy, cy: -cx, w: h, h: w },
    aspect: s.aspect ? 1 / s.aspect : null,
  }
}

/** Mirrors the whole result horizontally. */
export function flipHorizontal(s: EditState): EditState {
  return { ...s, flip: !s.flip, angle: -s.angle, crop: { ...s.crop, cx: -s.crop.cx } }
}

/** Changes the straighten angle, keeping the crop's aspect and shrinking it to fit. */
export function setAngle(s: EditState, src: Size, angle: number, base: Crop): EditState {
  const frame = frameSize(src, s.rot)
  return { ...s, angle, crop: fitCrop(base, frame, angle) }
}

// 3×3 affine matrices (row-major [a, b, c, d, e, f] meaning x' = a x + b y + c, y' = d x + e y + f).
type M = [number, number, number, number, number, number]
const mul = (p: M, q: M): M => [
  p[0] * q[0] + p[1] * q[3],
  p[0] * q[1] + p[1] * q[4],
  p[0] * q[2] + p[1] * q[5] + p[2],
  p[3] * q[0] + p[4] * q[3],
  p[3] * q[1] + p[4] * q[4],
  p[3] * q[2] + p[4] * q[5] + p[5],
]

/**
 * Matrix mapping output coordinates (0..1, y down) of a view of the frame region `view` (centered
 * frame pixels) to source texture coordinates (0..1).
 */
export function outputToSource(s: Pick<EditState, 'rot' | 'flip' | 'angle'>, src: Size, view: Crop): M {
  // output uv → frame point (after straighten)
  let m: M = [view.w, 0, view.cx - view.w / 2, 0, view.h, view.cy - view.h / 2]
  // undo straighten: rotate by −angle (visual clockwise rotation is (x cos − y sin, x sin + y cos))
  const a = rad(-s.angle)
  m = mul([Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0], m)
  // undo mirror
  if (s.flip) m = mul([-1, 0, 0, 0, 1, 0], m)
  // undo quarter turns: one CCW turn maps (x, y) → (y, −x); its inverse is (x, y) → (−y, x)
  for (let i = 0; i < s.rot; i++) m = mul([0, -1, 0, 1, 0, 0], m)
  // source centered pixels → texture uv
  return mul([1 / src.w, 0, 0.5, 0, 1 / src.h, 0.5], m)
}

/** Output size in source pixels for a crop, capped to `maxSide` / `maxArea`. */
export function outputSize(crop: Crop, maxSide: number, maxArea: number): Size {
  let w = crop.w
  let h = crop.h
  const k = Math.min(1, maxSide / Math.max(w, h), Math.sqrt(maxArea / (w * h)))
  w = Math.max(1, Math.round(w * k))
  h = Math.max(1, Math.round(h * k))
  return { w, h }
}
