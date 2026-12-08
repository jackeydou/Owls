import { ChevronRightIcon, PencilIcon } from '@renderer/components/ui/icons'
import { type CSSProperties, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'
import {
  DeviceGlyphIcon,
  DeviceIconDialog,
  type DeviceIconTarget,
  deviceColorVar,
  useDeviceIcon
} from './device-icon'
import { type DeviceEntry, needsCheck } from './devices'
import { threadState, useFleetStore } from './fleet'
import { useRemoteStore } from './store'

export function formatTime(at: string | number): string {
  return new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

/**
 * A device's icon in its color with its online dot. With a device id it is a button that opens
 * the icon dialog, showing a pencil under the pointer; a Mac still pairing keeps its default.
 */
export function DeviceIconButton({
  target,
  name,
  online,
  size = 'md',
  onOpen
}: {
  target: DeviceIconTarget
  name: string
  online: boolean | null
  size?: 'md' | 'lg'
  onOpen: () => void
}) {
  const { t } = useTranslation()
  const icon = useDeviceIcon(target)
  const style = { '--owl-c': deviceColorVar(icon.color) } as CSSProperties
  const glyph = size === 'lg' ? 22 : 16
  const dot =
    online === null ? null : (
      <i className={`remote-status remote-status-${online ? 'online' : 'offline'}`} aria-hidden />
    )
  if (!target.deviceId)
    return (
      <span className="remote-device-icon" data-size={size} style={style}>
        <DeviceGlyphIcon icon={icon} size={glyph} />
        {dot}
      </span>
    )
  return (
    <button
      type="button"
      className="remote-device-icon"
      data-size={size}
      data-editable
      style={style}
      aria-label={t('remote.icon.changeFor', { name })}
      onClick={onOpen}
    >
      <DeviceGlyphIcon icon={icon} size={glyph} />
      <PencilIcon size={10} className="remote-device-icon-edit" />
      {dot}
    </button>
  )
}

/** Threads running and waiting on the user on a Mac this one opens, as the home page counts them. */
function useActivity(deviceId: string | null): { run: number; wait: number } {
  const threads = useFleetStore((s) => (deviceId ? s.remote[deviceId] : undefined))
  if (!threads) return { run: 0, wait: 0 }
  let run = 0
  let wait = 0
  for (const router of threads.routers) {
    const state = threadState(router, threads.workers)
    if (state === 'run') run += 1
    if (state === 'wait') wait += 1
  }
  return { run, wait }
}

/** The line under a device's name: whether it is reachable now, and how. */
export function useDeviceStatus(entry: DeviceEntry): string {
  const { t } = useTranslation()
  const listening = useRemoteStore((s) => s.overview?.listening ?? false)
  const { client, device, relayMac } = entry
  const activity = useActivity(entry.deviceId)
  const parts: string[] = []
  if (!entry.deviceId) {
    parts.push(t(entry.online ? 'remote.status.pairing' : 'remote.status.pairWhenOnline'))
    return parts.join(' · ')
  }
  if (entry.kind === 'phone') {
    if (client?.connected) parts.push(t('remote.status.phoneConnected'))
    else if (client?.lastSeenAt)
      parts.push(t('remote.lastSeen', { time: formatTime(client.lastSeenAt) }))
    else parts.push(t('remote.neverSeen'))
    return parts.join(' · ')
  }
  if (device?.status === 'online') {
    parts.push(device.via ? t(`remote.status.onlineVia.${device.via}`) : t('remote.status.online'))
    if (activity.run) parts.push(t('remote.status.running', { count: activity.run }))
    if (activity.wait) parts.push(t('remote.status.waiting', { count: activity.wait }))
  } else if (device?.status === 'connecting') parts.push(t('remote.status.connecting'))
  else if (client?.connected && listening) parts.push(t('remote.status.online'))
  else {
    const seen = device?.lastSeenAt ?? client?.lastSeenAt
    parts.push(
      seen
        ? t('remote.status.offlineSince', { time: formatTime(seen) })
        : t('remote.status.offline')
    )
  }
  const direct = device?.status === 'online' && device.via === 'direct'
  if (!relayMac && !device?.relay && !direct) parts.push(t('remote.status.lanOnly'))
  return parts.join(' · ')
}

/** The capabilities a device row lists: whether it may use this Mac, and Router collaboration. */
function Capabilities({ entry }: { entry: DeviceEntry }) {
  const { t } = useTranslation()
  const { client, link } = entry
  return (
    <span className="remote-row-caps">
      {needsCheck(entry) ? (
        <span className="remote-cap" data-tone="wait">
          {t('remote.cap.check')}
        </span>
      ) : null}
      {client ? (
        <span className="remote-cap" data-off={!client.allowed || undefined}>
          {t(client.allowed ? 'remote.cap.uses' : 'remote.cap.usesOff')}
        </span>
      ) : null}
      {link && link.permission !== 'off' ? (
        <span className="remote-cap">
          {t('remote.cap.collaboration', {
            permission: t(`remote.collab.permission.${link.permission}`)
          })}
        </span>
      ) : null}
      {entry.kind === 'phone' && client?.notifications ? (
        <span className="remote-cap">{t('remote.cap.notifications')}</span>
      ) : null}
    </span>
  )
}

/**
 * One device in My devices: its icon (click to change it), name, status, and capabilities.
 * The rest of the row opens the device's details.
 */
export function DeviceListRow({ entry }: { entry: DeviceEntry }) {
  const { t } = useTranslation()
  const showDetail = useRemoteStore((s) => s.showDetail)
  const collaboration = useAppStore((s) => s.settings.experiments.crossDevice)
  const status = useDeviceStatus(entry)
  const [editing, setEditing] = useState(false)
  const name = entry.name || t('remote.account.unnamedMac')
  const target = { deviceId: entry.deviceId, key: entry.key, kind: entry.kind }
  return (
    <li className="remote-row">
      <DeviceIconButton
        target={target}
        name={name}
        online={entry.online}
        onOpen={() => setEditing(true)}
      />
      <button
        type="button"
        className="remote-row-open"
        aria-label={t('remote.row.open', { name })}
        onClick={() => showDetail(entry.key)}
      >
        <span className="remote-row-name">
          <strong>{name}</strong>
          <small>{status}</small>
        </span>
        <Capabilities entry={collaboration ? entry : { ...entry, link: null }} />
        <ChevronRightIcon size={16} className="remote-row-chevron" />
      </button>
      {editing && entry.deviceId ? (
        <DeviceIconDialog
          target={{ ...target, deviceId: entry.deviceId }}
          name={name}
          onClose={() => setEditing(false)}
        />
      ) : null}
    </li>
  )
}
