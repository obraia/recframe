import { create } from 'zustand'

export interface Toast {
  id: number
  message: string
  kind: 'info' | 'error' | 'success'
  action?: { label: string; run: () => void }
}

interface ToastState {
  toasts: Toast[]
  show: (message: string, opts?: { kind?: Toast['kind']; action?: Toast['action']; durationMs?: number }) => number
  dismiss: (id: number) => void
}

let seq = 0

export const useToasts = create<ToastState>()((set, get) => ({
  toasts: [],
  show: (message, opts = {}) => {
    const id = ++seq
    const toast: Toast = { id, message, kind: opts.kind ?? 'info', action: opts.action }
    set((s) => ({ toasts: [...s.toasts.slice(-2), toast] }))
    setTimeout(() => get().dismiss(id), opts.durationMs ?? (toast.kind === 'error' ? 6000 : 3500))
    return id
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })),
}))

export const toast = {
  info: (m: string) => useToasts.getState().show(m, { kind: 'info' }),
  success: (m: string) => useToasts.getState().show(m, { kind: 'success' }),
  error: (m: string) => useToasts.getState().show(m, { kind: 'error' }),
}
