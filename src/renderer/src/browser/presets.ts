import type { Preset } from '@shared/types'
import { formatNumber } from '@/lib/format'
import { hasMessage, t, type MessageKey } from '@/i18n'

/**
 * Viewports offered for recording. `width`×`height` is what the page lays out in (CSS pixels) and
 * `dpr` its pixel density; the video comes out at `width·dpr` × `height·dpr`, except that Chromium's
 * capture renders at most 2× the CSS size (`outputSize`).
 */
export interface PresetGroup {
  /** Translated with `t()`. */
  label: MessageKey
  presets: Preset[]
}

export const PRESET_GROUPS: PresetGroup[] = [
  {
    label: 'preset.group.desktop',
    presets: [
      { id: 'hd-1080', label: 'Full HD', width: 1920, height: 1080, dpr: 1, mobile: false },
      { id: 'laptop-1080', label: 'Laptop (Full HD)', width: 1280, height: 720, dpr: 1.5, mobile: false },
      { id: 'laptop-1440', label: 'Laptop 1440p', width: 1440, height: 810, dpr: 2, mobile: false },
      { id: 'uhd-4k', label: '4K', width: 1920, height: 1080, dpr: 2, mobile: false },
      { id: 'mac-16-10', label: 'MacBook 16:10', width: 1512, height: 945, dpr: 2, mobile: false },
    ],
  },
  {
    label: 'preset.group.phone',
    presets: [
      { id: 'phone-6-1', label: 'Phone 6.1″', width: 390, height: 844, dpr: 3, mobile: true },
      { id: 'phone-6-7', label: 'Phone 6.7″', width: 430, height: 932, dpr: 3, mobile: true },
      { id: 'android', label: 'Android', width: 412, height: 915, dpr: 2.625, mobile: true },
    ],
  },
  {
    label: 'preset.group.tablet',
    presets: [
      { id: 'tablet', label: 'Tablet portrait', width: 820, height: 1180, dpr: 2, mobile: true },
      { id: 'tablet-land', label: 'Tablet landscape', width: 1180, height: 820, dpr: 2, mobile: true },
    ],
  },
  {
    label: 'preset.group.social',
    presets: [
      { id: 'square', label: 'Square 1:1', width: 1080, height: 1080, dpr: 1, mobile: false },
      { id: 'portrait-4-5', label: 'Portrait 4:5', width: 1080, height: 1350, dpr: 1, mobile: false },
      { id: 'story', label: 'Vertical 9:16 (desktop)', width: 1080, height: 1920, dpr: 1, mobile: false },
    ],
  },
]

/** A preset's name in the current language (the stored `label` is the fallback, e.g. for old takes). */
export function presetLabel(p: Preset): string {
  const key = `preset.${p.id}`
  return hasMessage(key) ? t(key) : p.label
}

export const DEFAULT_PRESET = PRESET_GROUPS[0]!.presets[0]!

/**
 * Chromium's tab capture renders the page at up to twice its emulated size, shrunk by the scale it
 * is shown at on screen (`viewScale`, at most 1): a page shown at 50 % comes out at most at 1×.
 */
export const MAX_CAPTURE_SCALE = 2

/** Pixel density the recording reaches for `p` shown at `viewScale`. */
export function captureDensity(p: Preset, viewScale = 1): number {
  return Math.min(p.dpr, MAX_CAPTURE_SCALE * Math.min(1, viewScale))
}

/**
 * Pixel size of the recorded video (even numbers, as encoders want). `limited`: the window is too
 * small for the preset's density (the page is shown too small); `capped`: the preset asks for more
 * than the capture can render (over 2×).
 */
export function outputSize(p: Preset, viewScale = 1): { width: number; height: number; capped: boolean; limited: boolean; full: { width: number; height: number } } {
  const k = captureDensity(p, viewScale)
  const best = Math.min(p.dpr, MAX_CAPTURE_SCALE)
  return {
    width: Math.round(p.width * k) & ~1,
    height: Math.round(p.height * k) & ~1,
    capped: p.dpr > MAX_CAPTURE_SCALE,
    limited: k < best - 0.01,
    full: { width: Math.round(p.width * best) & ~1, height: Math.round(p.height * best) & ~1 },
  }
}

const RATIOS: [number, number][] = [
  [16, 9],
  [16, 10],
  [3, 2],
  [4, 3],
  [1, 1],
  [4, 5],
  [3, 4],
  [2, 3],
  [9, 16],
  [9, 19.5],
  [9, 20],
]

/** `16:9`, `9:19.5`… (the nearest common ratio within 2 %), else the ratio as a number. */
export function aspectLabel(w: number, h: number): string {
  const r = w / h
  const near = RATIOS.find(([a, b]) => Math.abs(a / b - r) / (a / b) < 0.02)
  return near ? `${formatNumber(near[0], 1)}:${formatNumber(near[1], 1)}` : formatNumber(r, 2)
}
