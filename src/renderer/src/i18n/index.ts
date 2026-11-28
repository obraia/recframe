import { ptBR } from './pt-BR'

export type MessageKey = keyof typeof ptBR
/** Every language must provide all keys. */
export type Messages = Record<MessageKey, string>

type PluralBase<K> = K extends `${infer B}_other` ? B : never
export type PluralKey = PluralBase<MessageKey>

export type Locale = 'pt-BR'

const catalogs: Record<Locale, Messages> = { 'pt-BR': ptBR }

let locale: Locale = 'pt-BR'
let messages: Messages = catalogs[locale]
let pluralRules = new Intl.PluralRules(locale)

export function setLocale(next: Locale) {
  locale = next
  messages = catalogs[next]
  pluralRules = new Intl.PluralRules(next)
  document.documentElement.lang = next
}

export function getLocale(): Locale {
  return locale
}

type Params = Record<string, string | number>

function interpolate(template: string, params?: Params): string {
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (m, name: string) => {
    const v = params[name]
    if (v === undefined) return m
    return typeof v === 'number' ? v.toLocaleString(locale) : v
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
