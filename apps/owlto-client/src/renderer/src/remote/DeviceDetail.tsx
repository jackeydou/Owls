import { PEER_PERMISSIONS, type PeerPermission } from '@owlto/sdk/shared/peers'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import { XIcon } from '@renderer/components/ui/icons'
import { SegmentedControl } from '@renderer/components/ui/segmented-control'
import { Switch } from '@renderer/components/ui/switch'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingRow } from '../app/SettingRow'
import { useAppStore } from '../app/store'
import { DeviceIconButton, useDeviceStatus } from './DeviceRow'
import { DeviceIconDialog } from './device-icon'
import { type DeviceEntry, entrySafetyCode, needsCheck } from './devices'
import { SafetyCode } from './pairing'
import { useRemoteStore } from './store'

/** Router collaboration with a paired Mac: what its Router may do with this one. */
function Collaboration({ entry }: { entry: DeviceEntry }) {
  const { t } = useTranslation()
  const settings = useAppStore((s) => s.settings)
  const saveSettings = useAppStore((s) => s.saveSettings)
  const setPermission = useRemoteStore((s) => s.setPeerPermission)
  const on = settings.experiments.crossDevice
  const { deviceId, link } = entry
  if (!deviceId) return null
  return (
    <section className="remote-detail-section" aria-labelledby="remote-detail-collab">
      <h4 id="remote-detail-collab">
        {t('remote.collab.title')}
        <span className="remote-badge">{t('remote.collab.experiment')}</span>
      </h4>
      <p className="remote-detail-help">{t('remote.collab.help')}</p>
      {!on ? (
        <ActionButton
          size="sm"
          variant="outline"
          onAction={() =>
            saveSettings({
              ...settings,
              experiments: { ...settings.experiments, crossDevice: true }
            })
          }
        >
          {t('remote.collab.turnOn')}
        </ActionButton>
      ) : link ? (
        <>
          <SegmentedControl<PeerPermission>
            value={link.permission}
            label={t('remote.collab.title')}
            options={PEER_PERMISSIONS.map((value) => ({
              value,
              label: t(`remote.collab.permission.${value}`)
            }))}
            onValueChange={(permission) => void setPermission(deviceId, permission)}
          />
          <p className="remote-detail-help">
            {t(`remote.collab.permissionHelp.${link.permission}`)}
          </p>
        </>
      ) : (
        <p className="remote-detail-help">{t('remote.collab.notYet')}</p>
      )}
    </section>
  )
}

/**
 * A Mac that paired on its own through the relay account: the user compares the six digits
 * with the same panel on the other Mac. Matching marks both directions checked; a mismatch
 * removes it, from the account too, since something else holds that Mac's place there.
 */
function SafetyCheck({ entry, onRemoved }: { entry: DeviceEntry; onRemoved: () => void }) {
  const { t } = useTranslation()
  const verify = useRemoteStore((s) => s.verifyDevice)
  const forget = useRemoteStore((s) => s.forgetDevice)
  const removeFromAccount = useRemoteStore((s) => s.relayRemoveMac)
  const code = entrySafetyCode(entry)
  const { deviceId, relayMac } = entry
  if (!deviceId || !code || !needsCheck(entry)) return null
  return (
    <section className="remote-detail-check" aria-labelledby="remote-detail-check">
      <h4 id="remote-detail-check">{t('remote.check.title')}</h4>
      <SafetyCode code={code} />
      <p className="remote-detail-help">{t('remote.check.help')}</p>
      <div className="remote-just-paired-actions">
        <ActionButton size="sm" onAction={() => verify(deviceId)}>
          {t('remote.safetyMatch')}
        </ActionButton>
        <ActionButton
          size="sm"
          variant="danger"
          onAction={async () => {
            await forget({ deviceId, used: entry.device !== null, uses: entry.client !== null })
            if (useRemoteStore.getState().error) return 'quiet'
            if (relayMac) await removeFromAccount(relayMac.mailbox)
            onRemoved()
            return 'quiet'
          }}
        >
          {t('remote.check.mismatch')}
        </ActionButton>
      </div>
    </section>
  )
}

/** Removes the device: from the relay account for an account Mac, else every pairing with it. */
function RemoveDevice({ entry, onRemoved }: { entry: DeviceEntry; onRemoved: () => void }) {
  const { t } = useTranslation()
  const forget = useRemoteStore((s) => s.forgetDevice)
  const removeFromAccount = useRemoteStore((s) => s.relayRemoveMac)
  const [confirm, setConfirm] = useState(false)
  const { deviceId, relayMac } = entry
  if (!deviceId && !relayMac) return null
  const remove = async () => {
    if (!confirm) {
      setConfirm(true)
      return 'quiet' as const
    }
    if (deviceId)
      await forget({ deviceId, used: entry.device !== null, uses: entry.client !== null })
    if (useRemoteStore.getState().error) return 'quiet' as const
    if (relayMac) await removeFromAccount(relayMac.mailbox)
    onRemoved()
    return 'quiet' as const
  }
  const label = relayMac ? 'remote.detail.removeFromAccount' : 'remote.detail.remove'
  return (
    <div className="remote-detail-foot">
      <ActionButton size="sm" variant="danger" onAction={remove}>
        {t(confirm ? 'remote.detail.removeConfirm' : label)}
      </ActionButton>
      <p className="remote-detail-help">
        {t(relayMac ? 'remote.detail.removeFromAccountHelp' : 'remote.detail.removeHelp')}
      </p>
    </div>
  )
}

/**
 * Reconnects to a Mac now instead of waiting for the next automatic try. Shows done when this
 * Mac's link to it is open afterwards, failed when it is still away.
 */
function ReconnectButton({ deviceId }: { deviceId: string }) {
  const { t } = useTranslation()
  const reconnect = useRemoteStore((s) => s.reconnectDevice)
  return (
    <ActionButton
      size="sm"
      variant="outline"
      doneLabel={t('remote.detail.reconnected')}
      failedLabel={t('remote.detail.stillOffline')}
      onAction={async () => {
        if (!(await reconnect(deviceId))) throw new Error('offline')
        return 'done'
      }}
    >
      {t('remote.detail.reconnect')}
    </ActionButton>
  )
}

/**
 * One device's details, beside the list: its icon and status, whether it may use this Mac,
 * Router collaboration for a Mac, and removing it.
 */
export function DeviceDetail({ entry, onClose }: { entry: DeviceEntry; onClose: () => void }) {
  const { t } = useTranslation()
  const setAllowed = useRemoteStore((s) => s.setClientAllowed)
  const login = useRemoteStore((s) =>
    s.overview?.relay.account.status === 'signed-in' ? s.overview.relay.account.login : null
  )
  const status = useDeviceStatus(entry)
  const [editing, setEditing] = useState(false)
  const [switching, setSwitching] = useState(false)
  const name = entry.name || t('remote.account.unnamedMac')
  const target = { deviceId: entry.deviceId, key: entry.key, kind: entry.kind }
  const { client } = entry
  return (
    <Dialog onClose={onClose} aria-labelledby="remote-detail-title" className="remote-detail">
      <div className="remote-detail-head">
        <DeviceIconButton
          target={target}
          name={name}
          online={entry.online}
          size="lg"
          onOpen={() => setEditing(true)}
        />
        <div className="remote-detail-title">
          <h2 id="remote-detail-title">{name}</h2>
          <p>
            {entry.relayMac && login
              ? `${status} · ${t('remote.detail.sameAccount', { login })}`
              : status}
          </p>
        </div>
        {entry.device ? <ReconnectButton deviceId={entry.device.deviceId} /> : null}
        <Button size="icon" variant="ghost" aria-label={t('remote.add.close')} onClick={onClose}>
          <XIcon size={16} />
        </Button>
      </div>
      <SafetyCheck entry={entry} onRemoved={onClose} />
      <section className="remote-detail-section" aria-labelledby="remote-detail-uses">
        <h4 id="remote-detail-uses">{t('remote.detail.towardThisMac')}</h4>
        {client ? (
          <SettingRow
            label={t('remote.detail.allowed')}
            description={t(
              entry.kind === 'phone'
                ? 'remote.detail.allowedHelpPhone'
                : 'remote.detail.allowedHelp'
            )}
            htmlFor="remote-detail-allowed"
          >
            <Switch
              id="remote-detail-allowed"
              checked={client.allowed}
              disabled={switching}
              onCheckedChange={(allowed) => {
                setSwitching(true)
                void setAllowed(client.deviceId, allowed).finally(() => setSwitching(false))
              }}
            />
          </SettingRow>
        ) : (
          <p className="remote-detail-help">
            {t(
              entry.deviceId
                ? 'remote.detail.notPairedBack'
                : entry.online
                  ? 'remote.detail.pairing'
                  : 'remote.detail.pairWhenOnline'
            )}
          </p>
        )}
      </section>
      {entry.kind === 'mac' && entry.device ? <Collaboration entry={entry} /> : null}
      <RemoveDevice entry={entry} onRemoved={onClose} />
      {editing && entry.deviceId ? (
        <DeviceIconDialog
          target={{ ...target, deviceId: entry.deviceId }}
          name={name}
          onClose={() => setEditing(false)}
        />
      ) : null}
    </Dialog>
  )
}
