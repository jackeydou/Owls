import { Button } from '@renderer/components/ui/button'
import { PlusIcon } from '@renderer/components/ui/icons'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { failureMessage } from '../app/failures'
import { useAppStore } from '../app/store'
import { AddDeviceDialog, type AddDeviceStart } from './AddDeviceDialog'
import { LinkModule, UsedModule, UsesModule } from './DeviceModules'
import { DeviceHover, DeviceIconButton } from './DeviceRow'
import { DeviceIconDialog } from './device-icon'
import { deviceEntries } from './devices'
import { useRemoteStore, watchRemote } from './store'
import './remote.css'
import './devices.css'

/**
 * Settings → Devices: one module per feature, laid flat down the page. Others use this Mac,
 * Use other Macs, and Mac collaboration each list the devices that take part in it, with only
 * that feature's actions; a device in several features shows in each.
 */
export function DevicesSettingsPane() {
  const { t } = useTranslation()
  const overview = useRemoteStore((s) => s.overview)
  const error = useRemoteStore((s) => s.error)
  const relayMacs = useRemoteStore((s) => s.relayMacs)
  const loadRelayMacs = useRemoteStore((s) => s.loadRelayMacs)
  const collaboration = useAppStore((s) => s.settings.experiments.crossDevice)
  const [adding, setAdding] = useState<AddDeviceStart | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const [editingThisMac, setEditingThisMac] = useState(false)
  const hover = useMemo(() => ({ hovered, setHovered }), [hovered])
  useEffect(() => watchRemote(), [])
  const account = overview?.relay.account
  const login = account?.status === 'signed-in' ? account.login : null
  useEffect(() => {
    if (login) void loadRelayMacs()
  }, [login, loadRelayMacs])
  if (!overview) return <section className="owlto-settings-section remote-settings" />
  const entries = deviceEntries(overview, login ? relayMacs : null, collaboration)
  const thisMac = { deviceId: overview.deviceId, key: overview.deviceId, kind: 'mac' } as const
  return (
    <section className="owlto-settings-section remote-settings">
      <div className="remote-page-head">
        <h2>{t('remote.title')}</h2>
        <span className="remote-this-mac">
          <DeviceIconButton
            target={thisMac}
            name={overview.deviceName}
            online={null}
            onOpen={() => setEditingThisMac(true)}
          />
          {t('remote.thisMacNamed', { name: overview.deviceName })}
        </span>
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
      <DeviceHover.Provider value={hover}>
        <UsesModule overview={overview} entries={entries} onAdd={setAdding} />
        <UsedModule
          overview={overview}
          entries={entries}
          collaboration={collaboration}
          canIntroduce={collaboration && overview.relay.enabled && login !== null}
          onAdd={setAdding}
        />
        <LinkModule overview={overview} entries={entries} collaboration={collaboration} />
      </DeviceHover.Provider>
      {editingThisMac ? (
        <DeviceIconDialog
          target={thisMac}
          name={overview.deviceName}
          onClose={() => setEditingThisMac(false)}
        />
      ) : null}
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
