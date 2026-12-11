import { useTranslation } from 'react-i18next'

/** Marks a feature that may still change, next to its name. */
export function BetaBadge() {
  const { t } = useTranslation()
  return <span className="owlto-badge">{t('features.beta')}</span>
}
