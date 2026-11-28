import { create } from 'zustand'

/**
 * The recorded page is a native view drawn above the app's HTML: while a dialog is open the page is
 * hidden so the dialog shows.
 */
export const useOverlays = create<{ count: number }>()(() => ({ count: 0 }))

export function overlayOpened(): () => void {
  useOverlays.setState((s) => ({ count: s.count + 1 }))
  let done = false
  return () => {
    if (done) return
    done = true
    useOverlays.setState((s) => ({ count: Math.max(0, s.count - 1) }))
  }
}
