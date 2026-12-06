import { Button } from '@renderer/components/ui/button'
import { PlusIcon, SmartphoneIcon } from '@renderer/components/ui/icons'
import { type ReactNode, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { RemoteOverview } from '../../../shared/remote'
import { failureMessage } from '../app/failures'
import { useAppStore } from '../app/store'
import { AddDeviceDialog, type AddDeviceStart } from './AddDeviceDialog'
import { DeviceList } from './DeviceList'
import { DeviceRequests } from './DeviceRequests'
import { type DeviceEntry, type DeviceFeature, deviceEntries, hasFeature } from './devices'
import { useRemoteStore, watchRemote } from './store'
import { ThisMacCard } from './ThisMacCard'
import './remote.css'
import './devices.css'

/** A feature with its state; clicking it shows only the devices that use it. */
function FeatureCard({
  feature,
  filter,
  onFilter,
  badge,
  stat
}: {
  feature: DeviceFeature
  filter: DeviceFeature | null
  onFilter: (feature: DeviceFeature | null) => void
  badge: { label: string; tone: 'on' | 'off' | 'beta' } | null
  stat: string
}) {
  const { t } = useTranslation()
  const selected = filter === feature
  return (
    <button
      type="button"
      className="remote-feature"
      aria-pressed={selected}
      onClick={() => onFilter(selected ? null : feature)}
    >
      <span className="remote-feature-top">
        <strong>{t(`remote.feature.${feature}.title`)}</strong>
        {badge ? (
          <span className="remote-feature-badge" data-tone={badge.tone}>
            {badge.label}
          </span>
        ) : null}
      </span>
      <span className="remote-feature-help">{t(`remote.feature.${feature}.help`)}</span>
      <span className="remote-feature-stat">{stat}</span>
    </button>
  )
}

function FeatureCards({
  overview,
  entries,
  collaboration,
  filter,
  onFilter
}: {
  overview: RemoteOverview
  entries: DeviceEntry[]
  collaboration: boolean
  filter: DeviceFeature | null
  onFilter: (feature: DeviceFeature | null) => void
}) {
  const { t } = useTranslation()
  const uses = entries.filter((each) => each.client).length
  const used = entries.filter((each) => each.device)
  const linked = overview.peers.filter((link) => link.state === 'active').length
  const asking = overview.peers.filter((link) => link.state === 'incoming').length
  return (
    <div className="remote-features">
      <FeatureCard
        feature="uses"
        filter={filter}
        onFilter={onFilter}
        badge={
          overview.listening
            ? { label: t('remote.feature.on'), tone: 'on' }
            : { label: t('remote.feature.off'), tone: 'off' }
        }
        stat={t('remote.feature.uses.stat', { count: uses })}
      />
      <FeatureCard
        feature="used"
        filter={filter}
        onFilter={onFilter}
        badge={null}
        stat={t('remote.feature.used.stat', {
          count: used.length,
          online: used.filter((each) => each.device?.status === 'online').length
        })}
      />
      {collaboration ? (
        <FeatureCard
          feature="linked"
          filter={filter}
          onFilter={onFilter}
          badge={{ label: t('remote.feature.experiment'), tone: 'beta' }}
          stat={t('remote.feature.linked.stat', { count: linked, asking })}
        />
      ) : null}
    </div>
  )
}

/** Shown until a device can use this Mac: pairing the phone is the usual first step. */
function PairPhoneCard({ onStart }: { onStart: (start: AddDeviceStart) => void }) {
  const { t } = useTranslation()
  return (
    <section className="remote-card remote-pair-phone" aria-labelledby="remote-pair-phone">
      <SmartphoneIcon size={28} />
      <div>
        <h3 id="remote-pair-phone">{t('remote.pairPhone.title')}</h3>
        <p>{t('remote.pairPhone.help')}</p>
        <ol>
          {(['install', 'pair', 'check'] as const).map((step) => (
            <li key={step}>{t(`remote.wizard.stepName.${step}`)}</li>
          ))}
        </ol>
        <div className="remote-pair-phone-actions">
          <Button size="sm" onClick={() => onStart('phone-code')}>
            {t('remote.pairPhone.showCode')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onStart('phone')}>
            {t('remote.pairPhone.getApp')}
          </Button>
        </div>
      </div>
    </section>
  )
}

function Section({
  title,
  aside,
  children
}: {
  title: string
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="remote-section">
      <div className="remote-section-head">
        <h3>{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}

/**
 * Settings → Devices: what this Mac does with phones and other Macs. The features lead; each
 * device shows once below them, with every way it works with this Mac.
 */
export function DevicesSettingsPane() {
  const { t } = useTranslation()
  const overview = useRemoteStore((s) => s.overview)
  const error = useRemoteStore((s) => s.error)
  const relayMacs = useRemoteStore((s) => s.relayMacs)
  const loadRelayMacs = useRemoteStore((s) => s.loadRelayMacs)
  const collaboration = useAppStore((s) => s.settings.experiments.crossDevice)
  const [filter, setFilter] = useState<DeviceFeature | null>(null)
  const [adding, setAdding] = useState<AddDeviceStart | null>(null)
  useEffect(() => watchRemote(), [])
  const account = overview?.relay.account
  const login = account?.status === 'signed-in' ? account.login : null
  useEffect(() => {
    if (login) void loadRelayMacs()
  }, [login, loadRelayMacs])
  if (!overview) return <section className="owlto-settings-section remote-settings" />
  const entries = deviceEntries(overview, login ? relayMacs : null, collaboration)
  // The collaboration card is gone while its experiment is off, and so is its filter.
  const shownFilter = filter === 'linked' && !collaboration ? null : filter
  const shown = shownFilter ? entries.filter((each) => hasFeature(each, shownFilter)) : entries
  return (
    <section className="owlto-settings-section remote-settings">
      <div className="remote-page-head">
        <div>
          <h2>{t('remote.title')}</h2>
          <p className="remote-intro">{t('remote.intro')}</p>
        </div>
        <Button size="sm" onClick={() => setAdding('phone')}>
          <PlusIcon size={14} />
          {t('remote.add.title')}
        </Button>
      </div>
      {error ? (
        <p className="remote-error" role="alert">
          {failureMessage(error)}
        </p>
      ) : null}
      <FeatureCards
        overview={overview}
        entries={entries}
        collaboration={collaboration}
        filter={shownFilter}
        onFilter={setFilter}
      />
      <ThisMacCard overview={overview} onShowAccountMacs={() => setFilter('account')} />
      {overview.clients.length === 0 ? <PairPhoneCard onStart={setAdding} /> : null}
      <DeviceRequests overview={overview} collaboration={collaboration} />
      <Section
        title={t('remote.list.title')}
        aside={
          <>
            <span className="remote-section-meta">
              {shownFilter
                ? t(`remote.list.filter.${shownFilter}`)
                : t('remote.list.count', { count: entries.length })}
            </span>
            {shownFilter ? (
              <Button size="sm" variant="link" onClick={() => setFilter(null)}>
                {t('remote.list.showAll')}
              </Button>
            ) : null}
          </>
        }
      >
        {shown.length ? (
          <DeviceList
            entries={shown}
            listening={overview.listening}
            collaboration={collaboration}
            canIntroduce={collaboration && overview.relay.enabled && login !== null}
            onPair={() => setAdding('mac-use')}
          />
        ) : (
          <p className="remote-empty">{t('remote.list.empty')}</p>
        )}
      </Section>
      {adding ? (
        <AddDeviceDialog
          overview={overview}
          start={adding}
          collaboration={collaboration}
          onClose={() => setAdding(null)}
        />
      ) : null}
    </section>
  )
}
