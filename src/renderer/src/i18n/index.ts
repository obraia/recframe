import { useSyncExternalStore } from 'react'
import type { UiLocale } from '@shared/types'
import { en } from './en'
import { es } from './es'
import { ptBR } from './pt-BR'

export type MessageKey = keyof typeof ptBR
/** Every language must provide all keys. */
export type Messages = Record<MessageKey, string>

type PluralBase<K> = K extends `${infer B}_other` ? B : never
export type PluralKey = PluralBase<MessageKey>

export type Locale = UiLocale

/** The languages the UI speaks, each named in itself (for the language picker). */
export const LOCALES: { id: Locale; name: string }[] = [
  { id: 'en', name: 'English' },
  { id: 'es', name: 'Español' },
  { id: 'pt-BR', name: 'Português (Brasil)' },
]

const catalogs: Record<Locale, Messages> = { en, es, 'pt-BR': ptBR }

/** The best UI language for a list of BCP 47 tags (the system's, in order of preference). */
export function matchLocale(tags: readonly string[]): Locale {
  for (const tag of tags) {
    const lang = tag.toLowerCase().split(/[-_]/)[0]
    if (lang === 'pt') return 'pt-BR'
    if (lang === 'es') return 'es'
    if (lang === 'en') return 'en'
  }
  return 'en'
}

/** The system's language, as far as the UI speaks it. */
export const systemLocale: Locale = matchLocale(typeof navigator === 'undefined' ? [] : navigator.languages)

let locale: Locale = systemLocale
let messages: Messages = catalogs[locale]
let pluralRules = new Intl.PluralRules(locale)
const listeners = new Set<() => void>()

export function setLocale(next: Locale) {
  if (next === locale) return
  locale = next
  messages = catalogs[next]
  pluralRules = new Intl.PluralRules(next)
  document.documentElement.lang = next
  listeners.forEach((l) => l())
}

export function getLocale(): Locale {
  return locale
}

/** The current language; the component re-renders when it changes. */
export function useLocale(): Locale {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    getLocale,
  )
}

/** Whether a key exists (for strings looked up by id, such as preset names). */
export function hasMessage(key: string): key is MessageKey {
  return key in messages
}

type Params = Record<string, string | number>

function interpolate(template: string, params?: Params): string {
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (m, name: string) => {
    const v = params[name]
    if (v === undefined) return m
    // No digit grouping: numbers in messages are mostly sizes (1920×1080), not amounts.
    return typeof v === 'number' ? v.toLocaleString(locale, { useGrouping: false, maximumFractionDigits: 3 }) : v
  })
}

/** Translate a message key, interpolating `{param}` placeholders. */
export function t(key: MessageKey, params?: Params): string {
  return interpolate(messages[key] ?? key, params)
}

/** Plural-aware translation: `tn('count.items', 3)` → "3 itens". `{count}` is always available. */
export function tn(base: PluralKey, count: number, params?: Params): string {
  const cat = pluralRules.select(count)
  const key = (`${base}_${cat}` in messages ? `${base}_${cat}` : `${base}_other`) as MessageKey
  return interpolate(messages[key], { count, ...params })
}

/** "Show in Finder" on macOS, "Show in folder" elsewhere. */
export function revealLabel(): string {
  return t(window.recorder?.platform === 'darwin' ? 'common.revealFinder' : 'common.revealFolder')
}
