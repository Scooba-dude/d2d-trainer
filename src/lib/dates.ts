// All dates in the app are "date keys": 'YYYY-MM-DD' strings in the phone's
// local time zone. Using strings avoids time-zone and daylight-saving surprises.

export type DateKey = string

const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** Today's (or the given moment's) date in local time, e.g. '2026-11-26'. */
export function toDateKey(d: Date = new Date()): DateKey {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function isDateKey(s: unknown): s is DateKey {
  if (typeof s !== 'string') return false
  const m = DATE_KEY_RE.exec(s)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const dt = new Date(y, mo - 1, d, 12)
  return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d
}

/** Local noon on that date. Noon keeps day arithmetic safe across DST changes. */
export function fromDateKey(key: DateKey): Date {
  const m = DATE_KEY_RE.exec(key)
  if (!m) throw new Error(`Not a date key: ${key}`)
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12)
}

export function addDays(key: DateKey, days: number): DateKey {
  const d = fromDateKey(key)
  d.setDate(d.getDate() + days)
  return toDateKey(d)
}

/** Whole days from a to b (positive when b is later). */
export function daysBetween(a: DateKey, b: DateKey): number {
  const ms = fromDateKey(b).getTime() - fromDateKey(a).getTime()
  return Math.round(ms / 86_400_000)
}

/** 0 = Sunday ... 6 = Saturday */
export function weekday(key: DateKey): number {
  return fromDateKey(key).getDay()
}

/** e.g. 'Thu, Nov 26' */
export function formatDateKey(key: DateKey, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }): string {
  return fromDateKey(key).toLocaleDateString(undefined, opts)
}
