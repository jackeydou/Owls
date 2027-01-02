const DAY = 86_400_000

/** A local calendar day as a whole number, so days subtract cleanly across DST changes. */
export function dayNumber(at: number): number {
  const date = new Date(at)
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY
}
/** Local midnight at the start of a day, for showing its date. */
export function dayDate(day: number): Date {
  const date = new Date(day * DAY)
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
}
/** How far through its local day a time is, from 0 up to 1. */
export function dayProgress(at: number): number {
  const date = new Date(at)
  return (date.getHours() * 60 + date.getMinutes()) / 1440
}
/** The local month of a day as a sortable `YYYY-MM` key. */
export function monthKey(day: number): string {
  return new Date(day * DAY).toISOString().slice(0, 7)
}
/** The first day of a `YYYY-MM` month, for showing its name. */
export function monthDate(key: string): Date {
  const [year, month] = key.split('-').map(Number)
  return new Date(year, month - 1, 1)
}
