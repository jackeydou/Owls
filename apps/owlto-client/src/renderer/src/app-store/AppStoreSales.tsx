import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { LoaderIcon } from '@renderer/components/ui/icons'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import type { AscSales } from '../../../shared/app-store'
import { useAppStore } from '../app/store'
import { ErrorLine, Section } from './parts'
import { appStoreActions, useAppStoreStore } from './store'

function useMoney() {
  const { i18n } = useTranslation()
  return (amount: number, currency: string) => {
    try {
      return new Intl.NumberFormat(i18n.language, { style: 'currency', currency }).format(amount)
    } catch {
      return `${amount.toFixed(2)} ${currency}`
    }
  }
}

/** Daily first-time downloads as a strip of bars; the totals beside it carry the numbers. */
function DownloadBars({ sales }: { sales: AscSales }) {
  const { t, i18n } = useTranslation()
  const peak = Math.max(1, ...sales.days.map((day) => day.downloads))
  const day = (date: string) =>
    new Intl.DateTimeFormat(i18n.language, { weekday: 'narrow', timeZone: 'UTC' }).format(
      new Date(`${date}T00:00:00Z`)
    )
  const summary = sales.days
    .map((item) =>
      item.available
        ? t('appStore.sales.barLabel', { date: item.date, count: item.downloads })
        : t('appStore.sales.barMissing', { date: item.date })
    )
    .join(', ')
  return (
    <div className="asc-bars" role="img" aria-label={summary}>
      {sales.days.map((item) => (
        <span key={item.date} className="asc-bar" data-missing={!item.available || undefined}>
          <i
            style={{
              height: `${Math.max(item.available ? 4 : 0, (item.downloads / peak) * 100)}%`
            }}
          />
          <small aria-hidden>{day(item.date)}</small>
        </span>
      ))}
    </div>
  )
}

/** Sales and Trends for the last week: downloads, updates, purchases, and proceeds. */
export function Sales({ projectId }: { projectId: string }) {
  const { t } = useTranslation()
  const money = useMoney()
  const state = useAppStoreStore((s) => s.sales[projectId])
  const showSettings = useAppStore((s) => s.showSettings)

  useEffect(() => {
    if (!state) void appStoreActions.loadSales(projectId)
  }, [projectId, state])

  const sales = state?.data ?? null
  const total = (key: 'downloads' | 'updates' | 'redownloads' | 'purchases') =>
    sales ? sales.days.reduce((sum, day) => sum + day[key], 0) : 0
  const missing = sales ? sales.days.filter((day) => !day.available).length : 0
  return (
    <Section title={t('appStore.sales.title')} meta={t('appStore.sales.range')}>
      {!sales && state?.status !== 'failed' ? (
        <p className="asc-empty asc-loading-line">
          <LoaderIcon size={14} className="animate-spin" />
          {t('appStore.sales.loading')}
        </p>
      ) : null}
      {sales ? (
        <div className="asc-sales">
          <dl className="asc-sales-totals">
            <div>
              <dt>{t('appStore.sales.downloads')}</dt>
              <dd>{total('downloads')}</dd>
            </div>
            <div>
              <dt>{t('appStore.sales.updates')}</dt>
              <dd>{total('updates')}</dd>
            </div>
            <div>
              <dt>{t('appStore.sales.redownloads')}</dt>
              <dd>{total('redownloads')}</dd>
            </div>
            <div>
              <dt>{t('appStore.sales.purchases')}</dt>
              <dd>{total('purchases')}</dd>
            </div>
          </dl>
          <DownloadBars sales={sales} />
          <p className="asc-sales-proceeds">
            <span>{t('appStore.sales.proceeds')}</span>
            <strong>
              {sales.proceeds.length
                ? sales.proceeds.map((item) => money(item.amount, item.currency)).join(' · ')
                : t('appStore.sales.noProceeds')}
            </strong>
          </p>
          {missing ? (
            <p className="asc-version-note">
              {t('appStore.sales.missingDays', { count: missing })}
            </p>
          ) : null}
        </div>
      ) : null}
      {state?.status === 'failed' ? (
        <div className="asc-sales-failure">
          <ErrorLine failure={state.failure} />
          {state.failure.code === 'asc_vendor_missing' ? (
            <Button size="sm" variant="outline" onClick={() => showSettings('appStore')}>
              {t('appStore.sales.addVendor')}
            </Button>
          ) : (
            <ActionButton
              size="sm"
              variant="outline"
              onAction={() => appStoreActions.loadSales(projectId)}
            >
              {t('appStore.pane.retry')}
            </ActionButton>
          )}
        </div>
      ) : null}
    </Section>
  )
}
