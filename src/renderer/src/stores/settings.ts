import { create } from 'zustand'
import type { Preset } from '@shared/types'
import { DEFAULT_PRESET } from '@/browser/presets'
import type { Locale } from '@/i18n'

export interface RecordSettings {
  preset: Preset
  fps: 30 | 60
  audio: boolean
  /** Seconds before recording starts (0 = right away). */
  countdown: 0 | 3 | 5
  lastUrl: string
  /** Mobile presets: turn the mouse into touch events (Chromium's touch pointer then shows in the video). */
  touchInput: boolean
  /** UI language; 'auto' follows the system. */
  language: Locale | 'auto'
}

const KEY = 'recframe:settings'

function load(): RecordSettings {
  const base: RecordSettings = { preset: DEFAULT_PRESET, fps: 60, audio: true, countdown: 3, lastUrl: '', touchInput: false, language: window.recorder?.forcedLocale ?? 'auto' }
  try {
    const saved = JSON.parse((localStorage.getItem(KEY) ?? localStorage.getItem('web-recorder:settings')) ?? 'null') as Partial<RecordSettings> | null
    const merged = saved ? { ...base, ...saved } : base
    // Tests pin the language whatever was saved.
    return window.recorder?.forcedLocale ? { ...merged, language: window.recorder.forcedLocale } : merged
  } catch {
    return base
  }
}

export const useSettings = create<RecordSettings & { set: (patch: Partial<RecordSettings>) => void }>()((set, get) => ({
  ...load(),
  set: (patch) => {
    set(patch)
    const { set: _omit, ...data } = { ...get() }
    void _omit
    try {
      localStorage.setItem(KEY, JSON.stringify(data))
    } catch {
      // Private mode or full storage: settings just don't persist.
    }
  },
}))
