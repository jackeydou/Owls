import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { type Choice, ChoiceSelect } from '@renderer/components/ui/choice-select'
import {
  FolderIcon,
  MessageStarIcon,
  ShieldCheckIcon,
  SmartphoneIcon
} from '@renderer/components/ui/icons'
import { Switch } from '@renderer/components/ui/switch'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PeerIntroduction, PeerPermission } from '../../../shared/peers'
import type { RemoteOverview } from '../../../shared/remote'
import { UIError } from '../app/failures'
import { useAppStore } from '../app/store'
import type { AddDeviceStart } from './AddDeviceDialog'
import { AddRow, DeviceModule, DeviceRow, formatTime, ModuleBadge } from './DeviceRow'
import type { DeviceEntry } from './devices'
import { JustPaired, SafetyCode } from './pairing'
import { ReachList } from './ReachList'
import { useRemoteStore } from './store'

function displayName(entry: DeviceEntry, fallback: string): string {
  return entry.name || fallback
}

/** Phones and Macs that drive this Mac, the remote access switch, and how they reach it. */
export function UsesModule({
  overview,
  entries,
  onAdd
}: {
  overview: RemoteOverview
  entries: DeviceEntry[]
  onAdd: (start: AddDeviceStart) => void
}) {
  const { t } = useTranslation()
  const setAccess = useRemoteStore((s) => s.setAccess)
  const revoke = useRemoteStore((s) => s.revokeClient)
  const [switching, setSwitching] = useState(false)
  const { listening, relay } = overview
  const uses = entries.filter((each) => each.client)
  const reach = !listening
    ? 'off'
    : relay.enabled && relay.state === 'online'
      ? 'internet'
      : 'network'
  const toggle = (checked: boolean) => {
    setSwitching(true)
    void setAccess(checked).finally(() => setSwitching(false))
  }
  return (
    <DeviceModule
      id="remote-module-uses"
      flow={['phone', 'mac', 'to', 'me']}
      title={t('remote.feature.uses.title')}
      meta={t('remote.feature.uses.stat', { count: uses.length })}
      control={
        <div className="remote-module-switch">
          <Switch
            id="remote-access"
            aria-label={t('remote.access')}
            checked={listening}
            disabled={switching}
            onCheckedChange={toggle}
          />
          <label htmlFor="remote-access">{t(`remote.reach.${reach}`)}</label>
        </div>
      }
    >
      {overview.listenError ? (
        <p className="remote-error" role="alert">
          {overview.listenError}
        </p>
      ) : null}
      {overview.justPaired ? <JustPaired paired={overview.justPaired} /> : null}
      {uses.length ? (
        <ul className="remote-rows">
          {uses.map((entry) => {
            const client = entry.client
            if (!client) return null
            const status = !listening
              ? t('remote.status.paused')
              : client.connected
                ? t('remote.connected')
                : client.lastSeenAt
                  ? t('remote.lastSeen', { time: formatTime(client.lastSeenAt) })
                  : t('remote.neverSeen')
            return (
              <DeviceRow
                key={entry.key}
                hoverKey={entry.key}
                kind={entry.kind}
                online={entry.online}
                name={displayName(entry, t('remote.account.unnamedMac'))}
                status={status}
                tone={listening ? undefined : 'paused'}
                entry={entry}
              >
                <ActionButton size="sm" variant="outline" onAction={() => revoke(client.deviceId)}>
                  {t('remote.detail.cutOff')}
                </ActionButton>
              </DeviceRow>
            )
          })}
        </ul>
      ) : null}
      {overview.clients.length === 0 ? (
        <div className="remote-pair-phone">
          <span className="remote-device-icon" data-empty>
            <SmartphoneIcon size={16} />
          </span>
          <strong>{t('remote.pairPhone.title')}</strong>
          <Button size="sm" onClick={() => onAdd('phone-code')}>
            {t('remote.pairPhone.showCode')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onAdd('phone')}>
            {t('remote.pairPhone.getApp')}
          </Button>
        </div>
      ) : (
        <AddRow label={t('remote.addRow.allow')} onClick={() => onAdd('mac-allow')} />
      )}
      {listening ? (
        <ReachList overview={overview} />
      ) : (
        <p className="remote-module-note">{t('remote.accessOff')}</p>
      )}
    </DeviceModule>
  )
}

/** A Mac on the relay account asked to link: accepting pairs and links, then shows the digits. */
function IntroductionRow({
  introduction,
  onAccepted
}: {
  introduction: PeerIntroduction
  onAccepted: (paired: { name: string; safetyCode: string }) => void
}) {
  const { t } = useTranslation()
  const accept = async () => {
    const reply = await window.owlto.remote.acceptPeerIntroduction(introduction.id)
    if (!reply.ok) throw new UIError(reply.error)
    onAccepted(reply.value)
    return 'quiet' as const
  }
  const decline = async () => {
    const reply = await window.owlto.remote.declinePeerIntroduction(introduction.id)
    if (!reply.ok) throw new UIError(reply.error)
    return 'quiet' as const
  }
  return (
    <DeviceRow
      hoverKey={`introduction:${introduction.id}`}
      kind="mac"
      online
      name={introduction.name}
      status={t('remote.status.introduction')}
      tone="ask"
    >
      <ActionButton size="sm" onAction={accept}>
        {t('remote.detail.pairAndLink')}
      </ActionButton>
      <ActionButton size="sm" variant="ghost" onAction={decline}>
        {t('remote.peers.decline')}
      </ActionButton>
    </DeviceRow>
  )
}

/** A Mac on the relay account this one never paired with: ask it to pair and link, or pair. */
function AccountMacRow({
  entry,
  canIntroduce,
  onPair
}: {
  entry: DeviceEntry
  canIntroduce: boolean
  onPair: () => void
}) {
  const { t } = useTranslation()
  const [asked, setAsked] = useState(false)
  const mac = entry.relayMac
  if (!mac) return null
  const introduce = async () => {
    const reply = await window.owlto.remote.introducePeer(mac.mailbox)
    if (!reply.ok) throw new UIError(reply.error)
    setAsked(true)
    return 'done' as const
  }
  return (
    <DeviceRow
      hoverKey={entry.key}
      kind="mac"
      online={entry.online}
      name={displayName(entry, t('remote.account.unnamedMac'))}
      status={
        asked
          ? t('remote.peers.introduced')
          : t(entry.online ? 'remote.status.accountOnline' : 'remote.status.accountOffline')
      }
      entry={entry}
    >
      {canIntroduce ? (
        <ActionButton
          size="sm"
          variant="outline"
          disabled={!mac.online}
          onAction={introduce}
          doneLabel={t('remote.peers.askedLabel')}
        >
          {t('remote.detail.pairAndLink')}
        </ActionButton>
      ) : (
        <Button size="sm" variant="outline" onClick={onPair}>
          {t('remote.detail.pairWith')}
        </Button>
      )}
    </DeviceRow>
  )
}

/** Macs this one drives, requests to pair from the relay account, and account Macs to pair. */
export function UsedModule({
  overview,
  entries,
  collaboration,
  canIntroduce,
  onAdd
}: {
  overview: RemoteOverview
  entries: DeviceEntry[]
  collaboration: boolean
  canIntroduce: boolean
  onAdd: (start: AddDeviceStart) => void
}) {
  const { t } = useTranslation()
  const remove = useRemoteStore((s) => s.removeDevice)
  const viewDevice = useAppStore((s) => s.viewDevice)
  // Kept here: accepting removes the introduction's row before the digits come back.
  const [accepted, setAccepted] = useState<{ name: string; safetyCode: string } | null>(null)
  const introductions = collaboration ? overview.peerIntroductions : []
  const used = entries.filter((each) => each.device)
  const accountOnly = entries.filter((each) => !each.deviceId && each.relayMac)
  return (
    <DeviceModule
      id="remote-module-used"
      flow={['me', 'to', 'mac', 'mac']}
      title={t('remote.feature.used.title')}
      meta={t('remote.feature.used.stat', {
        count: used.length,
        online: used.filter((each) => each.device?.status === 'online').length
      })}
      badges={
        introductions.length ? (
          <ModuleBadge tone="wait">
            {t('remote.feature.waiting', { count: introductions.length })}
          </ModuleBadge>
        ) : null
      }
    >
      {accepted ? (
        <div className="remote-just-paired" role="status">
          <strong>{t('remote.peers.pairedWith', { name: accepted.name })}</strong>
          <SafetyCode code={accepted.safetyCode} />
          <p className="remote-safety-help">{t('remote.safetyHelpClient')}</p>
          <div className="remote-just-paired-actions">
            <Button size="sm" onClick={() => setAccepted(null)}>
              {t('remote.peers.digitsMatch')}
            </Button>
          </div>
        </div>
      ) : null}
      {introductions.length || used.length || accountOnly.length ? (
        <ul className="remote-rows">
          {introductions.map((introduction) => (
            <IntroductionRow
              key={introduction.id}
              introduction={introduction}
              onAccepted={setAccepted}
            />
          ))}
          {used.map((entry) => {
            const device = entry.device
            if (!device) return null
            const status =
              device.status === 'online'
                ? device.via
                  ? t(`remote.status.onlineVia.${device.via}`)
                  : t('remote.status.online')
                : device.status === 'connecting'
                  ? t('remote.status.connecting')
                  : device.lastSeenAt
                    ? t('remote.lastSeen', { time: formatTime(device.lastSeenAt) })
                    : t('remote.neverSeen')
            return (
              <DeviceRow
                key={entry.key}
                hoverKey={entry.key}
                kind="mac"
                online={device.status === 'online'}
                name={device.name}
                status={status}
                entry={entry}
              >
                <ActionButton
                  size="sm"
                  variant={device.status === 'online' ? 'default' : 'outline'}
                  onAction={() => viewDevice(device.deviceId)}
                >
                  {t('remote.detail.open')}
                </ActionButton>
                <ActionButton size="sm" variant="ghost" onAction={() => remove(device.deviceId)}>
                  {t('remote.detail.unpair')}
                </ActionButton>
              </DeviceRow>
            )
          })}
          {accountOnly.map((entry) => (
            <AccountMacRow
              key={entry.key}
              entry={entry}
              canIntroduce={canIntroduce}
              onPair={() => onAdd('mac-use')}
            />
          ))}
        </ul>
      ) : null}
      <AddRow label={t('remote.addRow.use')} onClick={() => onAdd('mac-use')} />
    </DeviceModule>
  )
}

/** Cross-device collaboration: its switch, requests to link, linked Macs, and Macs to link. */
export function LinkModule({
  overview,
  entries,
  collaboration
}: {
  overview: RemoteOverview
  entries: DeviceEntry[]
  collaboration: boolean
}) {
  const { t } = useTranslation()
  const settings = useAppStore((s) => s.settings)
  const saveSettings = useAppStore((s) => s.saveSettings)
  const linkPeer = useRemoteStore((s) => s.linkPeer)
  const acceptPeer = useRemoteStore((s) => s.acceptPeer)
  const unlinkPeer = useRemoteStore((s) => s.unlinkPeer)
  const setPermission = useRemoteStore((s) => s.setPeerPermission)
  const [switching, setSwitching] = useState(false)
  const toggle = (crossDevice: boolean) => {
    setSwitching(true)
    void saveSettings({
      ...settings,
      experiments: { ...settings.experiments, crossDevice }
    }).finally(() => setSwitching(false))
  }
  const choices: Choice<PeerPermission>[] = [
    {
      value: 'projects',
      label: t('remote.peers.permission.projects'),
      description: t('remote.peers.permission.projectsHelp'),
      icon: FolderIcon
    },
    {
      value: 'conversation',
      label: t('remote.peers.permission.conversation'),
      description: t('remote.peers.permission.conversationHelp'),
      icon: MessageStarIcon
    },
    {
      value: 'trusted',
      label: t('remote.peers.permission.trusted'),
      description: t('remote.peers.permission.trustedHelp'),
      icon: ShieldCheckIcon
    }
  ]
  const byState = (state: 'incoming' | 'active' | 'outgoing') =>
    entries.filter((each) => each.link?.state === state)
  const asking = byState('incoming')
  const linked = byState('active')
  const waiting = byState('outgoing')
  const linkable = entries.filter((each) => each.device && !each.link)
  const linkedCount = overview.peers.filter((link) => link.state === 'active').length
  const row = (entry: DeviceEntry, status: string, tone?: 'ask') => ({
    hoverKey: entry.key,
    kind: 'mac' as const,
    online: entry.link?.online ?? entry.online,
    name: displayName(entry, t('remote.account.unnamedMac')),
    status,
    tone,
    entry
  })
  return (
    <DeviceModule
      id="remote-module-linked"
      flow={['me', 'both', 'mac']}
      title={t('remote.feature.linked.title')}
      meta={t('remote.feature.linked.count', { count: collaboration ? linkedCount : 0 })}
      control={
        <div className="remote-module-switch">
          <Switch
            id="remote-collaboration"
            aria-label={t('remote.feature.linked.title')}
            checked={collaboration}
            disabled={switching}
            onCheckedChange={toggle}
          />
          <label htmlFor="remote-collaboration">
            {t(collaboration ? 'remote.feature.on' : 'remote.feature.off')}
          </label>
        </div>
      }
      badges={
        <>
          <ModuleBadge tone="beta">{t('remote.feature.experiment')}</ModuleBadge>
          {asking.length ? (
            <ModuleBadge tone="wait">
              {t('remote.feature.waiting', { count: asking.length })}
            </ModuleBadge>
          ) : null}
        </>
      }
    >
      {!collaboration ? (
        <p className="remote-module-note">{t('remote.collaboration.off')}</p>
      ) : asking.length || linked.length || waiting.length || linkable.length ? (
        <ul className="remote-rows">
          {asking.map((entry) => {
            const deviceId = entry.deviceId
            if (!deviceId) return null
            return (
              <DeviceRow key={entry.key} {...row(entry, t('remote.peers.asking'), 'ask')}>
                <ActionButton size="sm" onAction={() => acceptPeer(deviceId)}>
                  {t('remote.peers.accept')}
                </ActionButton>
                <ActionButton size="sm" variant="ghost" onAction={() => unlinkPeer(deviceId)}>
                  {t('remote.peers.decline')}
                </ActionButton>
              </DeviceRow>
            )
          })}
          {linked.map((entry) => {
            const { deviceId, link } = entry
            if (!deviceId || !link) return null
            return (
              <DeviceRow
                key={entry.key}
                {...row(
                  entry,
                  t(link.online ? 'remote.status.linkedOnline' : 'remote.status.linkedOffline')
                )}
              >
                <ChoiceSelect
                  value={link.permission}
                  choices={choices}
                  onChange={(permission) => void setPermission(deviceId, permission)}
                />
                <ActionButton size="sm" variant="ghost" onAction={() => unlinkPeer(deviceId)}>
                  {t('remote.peers.unlink')}
                </ActionButton>
              </DeviceRow>
            )
          })}
          {waiting.map((entry) => {
            const deviceId = entry.deviceId
            if (!deviceId) return null
            return (
              <DeviceRow key={entry.key} {...row(entry, t('remote.peers.waiting'))}>
                <ActionButton size="sm" variant="ghost" onAction={() => unlinkPeer(deviceId)}>
                  {t('remote.pairCancel')}
                </ActionButton>
              </DeviceRow>
            )
          })}
          {linkable.map((entry) => {
            const deviceId = entry.deviceId
            if (!deviceId) return null
            return (
              <DeviceRow key={entry.key} {...row(entry, t('remote.peers.notLinked'))}>
                <ActionButton size="sm" variant="outline" onAction={() => linkPeer(deviceId)}>
                  {t('remote.peers.link')}
                </ActionButton>
              </DeviceRow>
            )
          })}
        </ul>
      ) : (
        <p className="remote-module-note">{t('remote.collaboration.empty')}</p>
      )}
    </DeviceModule>
  )
}
