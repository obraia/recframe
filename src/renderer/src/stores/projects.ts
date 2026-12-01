import { create } from 'zustand'

/** Bumped whenever the saved editing projects on disk change (the library lists them). */
export const useProjectsVersion = create<{ version: number; changed: () => void }>()((set) => ({
  version: 0,
  changed: () => set((s) => ({ version: s.version + 1 })),
}))
