import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { dayDate, monthDate } from './days'
import type { DayRange } from './history'

/** How days, stretches of days, months, and counts read in the window's language. */
export type Labels = {
  day(day: number, today: number): string
  range(range: DayRange, today: number): string
  month(key: string): string
  time(at: number): string
  number(value: number): string
}
export function useLabels(): Labels {
  const { t, i18n } = useTranslation()
  return useMemo(() => {
    const locale = i18n.language === 'zh-CN' ? 'zh-CN' : 'en'
    const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, options)
    const short = { month: 'short', day: 'numeric' } as const
    const recent = format({ ...short, weekday: 'short' })
    const dated = format({ ...short, year: 'numeric' })
    const plain = format(short)
    const month = format({ year: 'numeric', month: 'long' })
    const time = format({ hour: '2-digit', minute: '2-digit' })
    const numbers = new Intl.NumberFormat(locale)
    const sameYear = (day: number, today: number) =>
      dayDate(day).getFullYear() === dayDate(today).getFullYear()
    const label = (day: number, today: number) => {
      if (day === today) return t('overview.today')
      if (day === today - 1) return t('overview.yesterday')
      return (sameYear(day, today) ? recent : dated).format(dayDate(day))
    }
    return {
      day: label,
      range: ({ first, last }, today) =>
        first === last
          ? label(first, today)
          : (sameYear(first, today) ? plain : dated).formatRange(dayDate(first), dayDate(last)),
      month: (key) => month.format(monthDate(key)),
      time: (at) => time.format(at),
      number: (value) => numbers.format(value)
    }
  }, [t, i18n.language])
}
