import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { type Choice, ChoiceSelect } from '@renderer/components/ui/choice-select'
import {
  ChevronDownIcon,
  FolderIcon,
  LaptopIcon,
  MessageStarIcon,
  NetworkIcon,
  ShieldCheckIcon,
  SmartphoneIcon
} from '@renderer/components/ui/icons'
import { cn } from '@renderer/lib/utils'
import { type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PeerPermission } from '../../../shared/peers'
import { UIError } from '../app/failures'
import { useAppStore } from '../app/store'
import type { DeviceEntry } from './devices'
import { useRemoteStore } from './store'

function formatTime(at: string): string {
  return new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

/** The later of two timestamps, either of which may be missing. */
function latest(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a) return b ?? null
  if (!b) return a
  return a > b ? a : b
}

function DeviceIcon({ entry }: { entry: DeviceEntry }) {
  const Icon =
    entry.kind === 'phone' ? SmartphoneIcon : entry.kind === 'mac' ? LaptopIcon : NetworkIcon
  return (
    <span className="remote-device-icon">
      <Icon size={18} />
      <i
        className={`remote-status remote-status-${entry.online ? 'online' : 'offline'}`}
        aria-hidden
      />
    </span>
  )
}

/** One line under the name: online and how, or when it was last connected. */
function useStatusLine(entry: DeviceEntry): string {
  const { t } = useTranslation()
  if (!entry.deviceId)
    return t(entry.online ? 'remote.status.accountOnline' : 'remote.status.accountOffline')
  if (entry.device?.status === 'connecting') return t('remote.status.connecting')
  if (entry.online) {
    const via = entry.device?.via
    return via ? t(`remote.status.onlineVia.${via}`) : t('remote.status.online')
  }
  const seen = latest(entry.client?.lastSeenAt, entry.device?.lastSeenAt)
  return seen ? t('remote.lastSeen', { time: formatTime(seen) }) : t('remote.neverSeen')
}

type Chip = { label: string; tone?: 'muted' | 'ask' }

function useChips(entry: DeviceEntry, listening: boolean): Chip[] {
  const { t } = useTranslation()
  const chips: Chip[] = []
  if (entry.client)
    chips.push(
      listening
        ? { label: t('remote.chip.uses') }
        : { label: t('remote.chip.usesPaused'), tone: 'muted' }
    )
  if (entry.device) chips.push({ label: t('remote.chip.used') })
  const link = entry.link
  if (link?.state === 'active')
    chips.push({
      label: t('remote.chip.linked', {
        permission: t(`remote.peers.permission.${link.permission}`)
      })
    })
  if (link?.state === 'outgoing') chips.push({ label: t('remote.chip.linkWaiting'), tone: 'muted' })
  if (link?.state === 'incoming') chips.push({ label: t('remote.chip.linkAsking'), tone: 'ask' })
  if (!entry.deviceId) chips.push({ label: t('remote.chip.accountOnly'), tone: 'muted' })
  return chips
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="remote-panel">
      <h4>{title}</h4>
      {children}
    </section>
  )
}

/** Whether the device may drive this Mac, and a way to cut it off. */
function UsesPanel({ entry, listening }: { entry: DeviceEntry; listening: boolean }) {
  const { t } = useTranslation()
  const revoke = useRemoteStore((s) => s.revokeClient)
  const { client } = entry
  return (
    <Panel title={t('remote.detail.uses')}>
      <p>
        {!client
          ? t('remote.detail.usesNone')
          : !listening
            ? t('remote.detail.usesPaused')
            : client.connected
              ? t('remote.connected')
              : client.lastSeenAt
                ? t('remote.lastSeen', { time: formatTime(client.lastSeenAt) })
                : t('remote.neverSeen')}
      </p>
      {client ? (
        <div className="remote-panel-actions">
          <ActionButton size="sm" variant="outline" onAction={() => revoke(client.deviceId)}>
            {t('remote.detail.cutOff')}
          </ActionButton>
        </div>
      ) : null}
    </Panel>
  )
}

/** Whether this Mac drives the device: open its Router, or pair with it first. */
function UsedPanel({ entry, onPair }: { entry: DeviceEntry; onPair: () => void }) {
  const { t } = useTranslation()
  const remove = useRemoteStore((s) => s.removeDevice)
  const viewDevice = useAppStore((s) => s.viewDevice)
  const { device } = entry
  return (
    <Panel title={t('remote.detail.used')}>
      <p>
        {device
          ? [device.address ?? t('remote.viaRelayOnly'), t(`remote.status.${device.status}`)].join(
              ' · '
            )
          : t('remote.detail.usedNone')}
      </p>
      <div className="remote-panel-actions">
        {device ? (
          <>
            <ActionButton size="sm" onAction={() => viewDevice(device.deviceId)}>
              {t('remote.detail.open')}
            </ActionButton>
            <ActionButton size="sm" variant="ghost" onAction={() => remove(device.deviceId)}>
              {t('remote.detail.unpair')}
            </ActionButton>
          </>
        ) : (
          <Button size="sm" variant="outline" onClick={onPair}>
            {t('remote.detail.pairWith')}
          </Button>
        )}
      </div>
    </Panel>
  )
}

/** Cross-device collaboration with the device: link, answer, or choose what it may do. */
function LinkPanel({ entry }: { entry: DeviceEntry }) {
  const { t } = useTranslation()
  const linkPeer = useRemoteStore((s) => s.linkPeer)
  const acceptPeer = useRemoteStore((s) => s.acceptPeer)
  const unlinkPeer = useRemoteStore((s) => s.unlinkPeer)
  const setPermission = useRemoteStore((s) => s.setPeerPermission)
  const { link, deviceId } = entry
  if (!deviceId) return null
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
  const text = !link
    ? entry.device
      ? t('remote.peers.notLinked')
      : t('remote.detail.linkNeedsPair')
    : link.state === 'outgoing'
      ? t('remote.peers.waiting')
      : link.state === 'incoming'
        ? t('remote.peers.asking')
        : t('remote.detail.linked')
  return (
    <Panel title={t('remote.detail.collaboration')}>
      <p>{text}</p>
      <div className="remote-panel-actions">
        {!link && entry.device ? (
          <ActionButton size="sm" variant="outline" onAction={() => linkPeer(deviceId)}>
            {t('remote.peers.link')}
          </ActionButton>
        ) : null}
        {link?.state === 'incoming' ? (
          <ActionButton size="sm" onAction={() => acceptPeer(deviceId)}>
            {t('remote.peers.accept')}
          </ActionButton>
        ) : null}
        {link?.state === 'active' ? (
          <ChoiceSelect
            value={link.permission}
            choices={choices}
            onChange={(permission) => void setPermission(deviceId, permission)}
          />
        ) : null}
        {link ? (
          <ActionButton size="sm" variant="ghost" onAction={() => unlinkPeer(deviceId)}>
            {link.state === 'incoming'
              ? t('remote.peers.decline')
              : link.state === 'outgoing'
                ? t('remote.pairCancel')
                : t('remote.peers.unlink')}
          </ActionButton>
        ) : null}
      </div>
    </Panel>
  )
}

/** A Mac on the relay account that this one never paired with. */
function AccountMacDetail({ entry, canIntroduce }: { entry: DeviceEntry; canIntroduce: boolean }) {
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
    <div className="remote-account-mac">
      <p>{asked ? t('remote.peers.introduced') : t('remote.detail.accountOnly')}</p>
      {canIntroduce ? (
        <ActionButton
          size="sm"
          disabled={!mac.online}
          onAction={introduce}
          doneLabel={t('remote.peers.askedLabel')}
        >
          {t('remote.detail.pairAndLink')}
        </ActionButton>
      ) : null}
    </div>
  )
}

function DeviceDetail({
  entry,
  listening,
  collaboration,
  canIntroduce,
  onPair
}: {
  entry: DeviceEntry
  listening: boolean
  collaboration: boolean
  canIntroduce: boolean
  onPair: () => void
}) {
  const { t } = useTranslation()
  const forget = useRemoteStore((s) => s.forgetDevice)
  const removeFromAccount = useRemoteStore((s) => s.relayRemoveMac)
  const { deviceId, relayMac } = entry
  const pairedAt = entry.device?.pairedAt ?? entry.client?.pairedAt ?? null
  const meta = [
    pairedAt
      ? t('remote.detail.pairedAt', {
          date: new Date(pairedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })
        })
      : null,
    relayMac && deviceId ? t('remote.detail.onAccount') : null
  ].filter((each): each is string => each !== null)
  return (
    <div className="remote-device-detail">
      {deviceId ? (
        <div className="remote-panels">
          <UsesPanel entry={entry} listening={listening} />
          {entry.kind === 'mac' ? <UsedPanel entry={entry} onPair={onPair} /> : null}
          {entry.kind === 'mac' && collaboration ? <LinkPanel entry={entry} /> : null}
        </div>
      ) : (
        <AccountMacDetail entry={entry} canIntroduce={canIntroduce} />
      )}
      <div className="remote-device-foot">
        <span>{meta.join(' · ')}</span>
        {relayMac ? (
          <ActionButton
            size="sm"
            variant="ghost"
            onAction={() => removeFromAccount(relayMac.mailbox)}
          >
            {t('remote.detail.removeFromAccount')}
          </ActionButton>
        ) : null}
        {deviceId ? (
          <ActionButton
            size="sm"
            variant="danger"
            onAction={() =>
              forget({
                deviceId,
                linked: entry.link !== null,
                used: entry.device !== null,
                uses: entry.client !== null
              })
            }
          >
            {t('remote.detail.forget')}
          </ActionButton>
        ) : null}
      </div>
    </div>
  )
}

function DeviceRow({
  entry,
  open,
  onToggle,
  ...detail
}: {
  entry: DeviceEntry
  open: boolean
  onToggle: () => void
  listening: boolean
  collaboration: boolean
  canIntroduce: boolean
  onPair: () => void
}) {
  const { t } = useTranslation()
  const status = useStatusLine(entry)
  const chips = useChips(entry, detail.listening)
  const detailId = `remote-device-${entry.key}`
  return (
    <li className={cn('remote-entry', open && 'remote-entry-open')}>
      <button
        type="button"
        className="remote-entry-head"
        aria-expanded={open}
        aria-controls={detailId}
        onClick={onToggle}
      >
        <DeviceIcon entry={entry} />
        <span className="remote-entry-name">
          <strong>{entry.name || t('remote.account.unnamedMac')}</strong>
          <small>{status}</small>
        </span>
        <span className="remote-chips">
          {chips.map((chip) => (
            <span key={chip.label} className="remote-chip" data-tone={chip.tone}>
              {chip.label}
            </span>
          ))}
        </span>
        <ChevronDownIcon size={16} className="remote-entry-chevron" />
      </button>
      {open ? (
        <div id={detailId}>
          <DeviceDetail entry={entry} {...detail} />
        </div>
      ) : null}
    </li>
  )
}

/** Every device once; a row opens to what it does with this Mac, one panel per feature. */
export function DeviceList({
  entries,
  ...detail
}: {
  entries: DeviceEntry[]
  listening: boolean
  collaboration: boolean
  canIntroduce: boolean
  onPair: () => void
}) {
  const [open, setOpen] = useState<string | null>(null)
  return (
    <ul className="remote-entries">
      {entries.map((entry) => (
        <DeviceRow
          key={entry.key}
          entry={entry}
          open={open === entry.key}
          onToggle={() => setOpen((current) => (current === entry.key ? null : entry.key))}
          {...detail}
        />
      ))}
    </ul>
  )
}
