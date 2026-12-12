import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/** A small label next to a name, such as Beta or New. */
export function Badge({ children }: { children: ReactNode }) {
  return <span className="owlto-badge">{children}</span>
}

/** Marks a feature that may still change, next to its name. */
export function BetaBadge() {
  const { t } = useTranslation()
  return <Badge>{t('features.beta')}</Badge>
}
