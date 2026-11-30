import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

/** Re-renders every minute so relative times stay current. */
export function useMinuteClock(): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

/** Formats a time as "5 minutes ago", "yesterday", in the app's language. */
export function useRelativeTime(): (iso: string, now: number) => string {
  const { i18n } = useTranslation()
  return useMemo(() => {
    const format = new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto' })
    return (iso, now) => {
      const minutes = Math.round((Date.parse(iso) - now) / 60_000)
      if (Math.abs(minutes) < 60) return format.format(minutes, 'minute')
      const hours = Math.round(minutes / 60)
      if (Math.abs(hours) < 24) return format.format(hours, 'hour')
      return format.format(Math.round(hours / 24), 'day')
    }
  }, [i18n.language])
}
