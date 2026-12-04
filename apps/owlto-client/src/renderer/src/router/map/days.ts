const pad = (n: number) => String(n).padStart(2, '0')

/** The local calendar day of an ISO time, as a sortable `YYYY-MM-DD` key. */
export function localDay(iso: string): string {
  const date = new Date(iso)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export type DayLabel =
  | { kind: 'today' }
  | { kind: 'yesterday' }
  | { kind: 'date'; date: Date; sameYear: boolean }

/** How a finished-work day reads relative to `now`: Today, Yesterday, or its date. */
export function dayLabel(day: string, now: number): DayLabel {
  const [year, month, date] = day.split('-').map(Number)
  const at = new Date(year, month - 1, date)
  const today = new Date(now)
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  if (day === localDay(today.toISOString())) return { kind: 'today' }
  if (day === localDay(yesterday.toISOString())) return { kind: 'yesterday' }
  return { kind: 'date', date: at, sameYear: year === today.getFullYear() }
}
