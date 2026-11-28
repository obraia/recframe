import { create } from 'zustand'
import type { Take } from '@shared/types'
import { Recording, type RecordOptions } from '@/recording/recorder'
import { t } from '@/i18n'
import { toast } from './toast'

type Status = 'idle' | 'countdown' | 'recording' | 'saving'

interface RecordingState {
  status: Status
  /** Countdown seconds left. */
  count: number
  /** `performance.now()` when recording started. */
  since: number
  /** Bumped whenever the takes on disk change. */
  takesVersion: number
  lastTake: Take | null
  start: (opts: RecordOptions, countdown: number) => Promise<void>
  stop: () => Promise<Take | null>
  cancel: () => Promise<void>
  takesChanged: () => void
}

let current: Recording | null = null
let countdownTimer: ReturnType<typeof setInterval> | null = null

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

export const useRecording = create<RecordingState>()((set, get) => ({
  status: 'idle',
  count: 0,
  since: 0,
  takesVersion: 0,
  lastTake: null,

  start: async (opts, countdown) => {
    if (get().status !== 'idle') return
    if (countdown > 0) {
      set({ status: 'countdown', count: countdown })
      const go = await new Promise<boolean>((resolve) => {
        countdownTimer = setInterval(() => {
          if (get().status !== 'countdown') {
            clearInterval(countdownTimer!)
            resolve(false)
            return
          }
          const left = get().count - 1
          if (left <= 0) {
            clearInterval(countdownTimer!)
            resolve(true)
          } else set({ count: left })
        }, 1000)
      })
      if (!go) return
    }
    set({ status: 'recording', count: 0, since: performance.now() })
    try {
      current = await Recording.start(opts)
      set({ since: performance.now() })
      const rec = current
      rec.error.catch((e: unknown) => {
        if (current !== rec) return
        toast.error(t('record.failed', { error: message(e) }))
        void get().cancel()
      })
    } catch (e) {
      current = null
      set({ status: 'idle' })
      toast.error(t('record.cannotStart', { error: message(e) }))
    }
  },

  stop: async () => {
    const s = get().status
    if (s === 'countdown') {
      set({ status: 'idle', count: 0 })
      return null
    }
    if (s !== 'recording' || !current) return null
    const rec = current
    current = null
    set({ status: 'saving' })
    try {
      const take = await rec.stop()
      set((st) => ({ status: 'idle', lastTake: take, takesVersion: st.takesVersion + 1 }))
      return take
    } catch (e) {
      set({ status: 'idle' })
      toast.error(t('record.cannotSave', { error: message(e) }))
      return null
    }
  },

  cancel: async () => {
    if (get().status === 'countdown') {
      set({ status: 'idle', count: 0 })
      return
    }
    const rec = current
    current = null
    set({ status: 'idle' })
    await rec?.cancel()
  },

  takesChanged: () => set((st) => ({ takesVersion: st.takesVersion + 1 })),
}))
