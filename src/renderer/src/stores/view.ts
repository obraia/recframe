import { create } from 'zustand'
import type { ViewLayout } from '@shared/types'

/** Where the recorded page is shown and at what scale (sets the recording's resolution). */
export const useView = create<{ layout: ViewLayout | null }>()(() => ({ layout: null }))
