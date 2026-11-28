import { useCallback, useState } from 'react'

interface History<T> {
  past: T[]
  present: T
  future: T[]
  /** Changes with the same tag in quick succession (a slider drag) become one undo step. */
  tag: string | null
  at: number
}

const COALESCE_MS = 1200
const MAX_STEPS = 100

/** Undo/redo state. `set(next, tag)` coalesces consecutive changes that share `tag`. */
export function useHistory<T>(initial: () => T) {
  const [h, setH] = useState<History<T>>(() => ({ past: [], present: initial(), future: [], tag: null, at: 0 }))

  const set = useCallback((next: T | ((prev: T) => T), tag?: string) => {
    setH((s) => {
      const value = typeof next === 'function' ? (next as (p: T) => T)(s.present) : next
      if (Object.is(value, s.present)) return s
      const now = Date.now()
      if (tag && tag === s.tag && now - s.at < COALESCE_MS) return { ...s, present: value, at: now }
      return { past: [...s.past, s.present].slice(-MAX_STEPS), present: value, future: [], tag: tag ?? null, at: now }
    })
  }, [])

  const undo = useCallback(() => {
    setH((s) => {
      const prev = s.past[s.past.length - 1]
      if (prev === undefined) return s
      return { past: s.past.slice(0, -1), present: prev, future: [s.present, ...s.future], tag: null, at: 0 }
    })
  }, [])

  const redo = useCallback(() => {
    setH((s) => {
      const [next, ...rest] = s.future
      if (next === undefined) return s
      return { past: [...s.past, s.present], present: next, future: rest, tag: null, at: 0 }
    })
  }, [])

  /** Ends the current coalescing run (e.g. on pointer up), so the next change is a new step. */
  const seal = useCallback(() => setH((s) => (s.tag ? { ...s, tag: null } : s)), [])

  return { state: h.present, tag: h.tag, set, undo, redo, seal, canUndo: h.past.length > 0, canRedo: h.future.length > 0 }
}
