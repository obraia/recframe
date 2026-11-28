import { useSyncExternalStore } from 'react'

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query)
      m.addEventListener('change', cb)
      return () => m.removeEventListener('change', cb)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}

/** Desktop layout: wide **and** tall enough (a phone in landscape is not). Same rule as the `desk:` CSS variant. */
export const DESKTOP_QUERY = '(min-width: 768px) and (min-height: 500px)'
export const useIsDesktop = () => useMediaQuery(DESKTOP_QUERY)

/** Phone held sideways. Same rule as the `phone-landscape:` CSS variant. */
export const usePhoneLandscape = () => useMediaQuery('(orientation: landscape) and (max-height: 499.98px)')
