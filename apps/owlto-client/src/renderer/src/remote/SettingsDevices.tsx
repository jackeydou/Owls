import { Button } from '@renderer/components/ui/button'
import { PlusIcon } from '@renderer/components/ui/icons'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { failureMessage } from '../app/failures'
import { useAppStore } from '../app/store'
import { AddDeviceDialog, type AddDeviceStart } from './AddDeviceDialog'
import { ConnectionDetails } from './ConnectionDetails'
import { DeviceDetail } from './DeviceDetail'
import { DeviceListRow } from './DeviceRow'
import { deviceEntries } from './devices'
import { JustPaired } from './pairing'
import { useRemoteStore, watchRemote } from './store'
import { ThisMacCard } from './ThisMacCard'
import './remote.css'
import './devices.css'

/**
 * Settings → Devices: this Mac and the switches that decide who reaches it, then one list of
 * the user's devices. Macs on the same relay account appear on their own; a row opens the
 * device's details, where each capability has its own switch.
 */
export function DevicesSettingsPane() {
  const { t } = useTranslation()
  const overview = useRemoteStore((s) => s.overview)
  const error = useRemoteStore((s) => s.error)
  const relayMacs = useRemoteStore((s) => s.relayMacs)
  const loadRelayMacs = useRemoteStore((s) => s.loadRelayMacs)
  const detail = useRemoteStore((s) => s.detail)
  const showDetail = useRemoteStore((s) => s.showDetail)
  const collaboration = useAppStore((s) => s.settings.experiments.crossDevice)
  const [adding, setAdding] = useState<AddDeviceStart | null>(null)
  useEffect(() => watchRemote(), [])
  useEffect(() => () => showDetail(null), [showDetail])
  const account = overview?.relay.account
  const login = account?.status === 'signed-in' ? account.login : null
  useEffect(() => {
    if (login) void loadRelayMacs()
  }, [login, loadRelayMacs])
  if (!overview) return <section className="owlto-settings-section remote-settings" />
  const entries = deviceEntries(overview, login ? relayMacs : null, collaboration)
  const opened = detail ? entries.find((entry) => entry.key === detail) : undefined
  return (
    <section className="owlto-settings-section remote-settings">
      <div className="remote-page-head">
        <h2>{t('remote.title')}</h2>
        <Button size="sm" onClick={() => setAdding('choose')}>
          <PlusIcon size={14} />
          {t('remote.add.title')}
        </Button>
      </div>
      {error ? (
        <p className="remote-error" role="alert">
          {failureMessage(error)}
        </p>
      ) : null}
      <ThisMacCard overview={overview} />
      <section className="remote-list" aria-labelledby="remote-list-title">
        <div className="remote-list-head">
          <h3 id="remote-list-title">{t('remote.list.title')}</h3>
          <p>{t(login ? 'remote.list.accountHelp' : 'remote.list.signedOutHelp')}</p>
        </div>
        {overview.justPaired && !adding ? <JustPaired paired={overview.justPaired} /> : null}
        {entries.length ? (
          <ul className="remote-rows">
            {entries.map((entry) => (
              <DeviceListRow key={entry.key} entry={entry} />
            ))}
          </ul>
        ) : (
          <div className="remote-list-empty">
            <p>{t('remote.list.empty')}</p>
            <Button size="sm" variant="outline" onClick={() => setAdding('phone-code')}>
              {t('remote.list.pairPhone')}
            </Button>
          </div>
        )}
      </section>
      <ConnectionDetails overview={overview} />
      {opened ? <DeviceDetail entry={opened} onClose={() => showDetail(null)} /> : null}
      {adding ? (
        <AddDeviceDialog overview={overview} start={adding} onClose={() => setAdding(null)} />
      ) : null}
    </section>
  )
}
