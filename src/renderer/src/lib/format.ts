import { getLocale, t } from '@/i18n'

const fmtCache = new Map<string, Intl.DateTimeFormat>()
function dtf(opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const k = getLocale() + JSON.stringify(opts)
  let f = fmtCache.get(k)
  if (!f) fmtCache.set(k, (f = new Intl.DateTimeFormat(getLocale(), opts)))
  return f
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Local calendar day `YYYY-MM-DD` of an RFC 3339 timestamp. */
export function dayKey(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function dayKeyOf(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** "Hoje", "Ontem", "sábado, 4 de mai." or "sáb., 4 de mai. de 2023". */
export function formatDayHeader(key: string, now = new Date()): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number]
  const date = new Date(y, m - 1, d)
  if (key === dayKeyOf(now)) return t('date.today')
  const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (key === dayKeyOf(yest)) return t('date.yesterday')
  if (y === now.getFullYear()) return dtf({ weekday: 'long', day: 'numeric', month: 'short' }).format(date)
  return dtf({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(date)
}

/** "mai. de 2024" for a `YYYY-MM` bucket. */
export function formatMonth(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return dtf({ month: 'short', year: 'numeric' }).format(new Date(y, m - 1, 1))
}

export function formatDateTime(iso: string): string {
  return dtf({ dateStyle: 'full', timeStyle: 'short' }).format(new Date(iso))
}

export function formatDateShort(iso: string): string {
  const d = new Date(iso)
  const sameYear = d.getFullYear() === new Date().getFullYear()
  return dtf(sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' }).format(d)
}

export function formatTime(iso: string): string {
  return dtf({ hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
}

export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = bytes
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toLocaleString(getLocale(), { maximumFractionDigits: v < 10 && i > 0 ? 1 : 0 })} ${units[i]}`
}

export function formatDuration(ms: number): string {
  const total = Math.round(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

export function formatNumber(n: number, digits = 0): string {
  return n.toLocaleString(getLocale(), { maximumFractionDigits: digits })
}
