import { IconButton } from '@renderer/components/ui/icon-button'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  EllipsisIcon,
  LaptopIcon,
  NetworkIcon,
  PencilIcon,
  PlusIcon,
  SmartphoneIcon
} from '@renderer/components/ui/icons'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@renderer/components/ui/menu'
import { type CSSProperties, createContext, type ReactNode, useContext, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  DeviceGlyphIcon,
  DeviceIconDialog,
  type DeviceIconTarget,
  deviceColorVar,
  useDeviceIcon
} from './device-icon'
import type { DeviceEntry, DeviceKind } from './devices'
import { useRemoteStore } from './store'

/**
 * The device under the pointer or focus. A device shows in each module it works in, so all its
 * rows light up together.
 */
export const DeviceHover = createContext<{
  hovered: string | null
  setHovered: (key: string | null) => void
}>({ hovered: null, setHovered: () => {} })

export function formatTime(at: string): string {
  return new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function KindIcon({ kind, size }: { kind: DeviceKind; size: number }) {
  const Icon = kind === 'phone' ? SmartphoneIcon : kind === 'mac' ? LaptopIcon : NetworkIcon
  return <Icon size={size} />
}

type FlowPart = 'phone' | 'mac' | 'me' | 'to' | 'both'

/** A module's direction as a picture: which devices, which way, and this Mac (dark). */
export function Flow({ parts }: { parts: FlowPart[] }) {
  return (
    <div className="remote-flow" aria-hidden>
      {parts.map((part, index) => {
        const key = `${part}-${index}`
        if (part === 'to')
          return <ArrowRightIcon key={key} size={16} className="remote-flow-arrow" />
        if (part === 'both')
          return (
            <span key={key} className="remote-flow-both">
              <ArrowRightIcon size={14} />
              <ArrowLeftIcon size={14} />
            </span>
          )
        return (
          <span key={key} className="remote-flow-device" data-me={part === 'me' || undefined}>
            <KindIcon kind={part === 'phone' ? 'phone' : 'mac'} size={16} />
          </span>
        )
      })}
    </div>
  )
}

/**
 * One feature of the Devices page: its picture, name, count, and switch in the left column,
 * its devices in the right one. Modules sit on the page itself, split by a rule.
 */
export function DeviceModule({
  id,
  flow,
  title,
  meta,
  control,
  badges,
  children
}: {
  id: string
  flow: FlowPart[]
  title: string
  meta: string
  control?: ReactNode
  badges?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="remote-module" aria-labelledby={id}>
      <div className="remote-module-side">
        <Flow parts={flow} />
        <div>
          <h3 id={id}>{title}</h3>
          <p>{meta}</p>
        </div>
        {control}
        {badges ? <div className="remote-module-badges">{badges}</div> : null}
      </div>
      <div className="remote-module-body">{children}</div>
    </section>
  )
}

export function ModuleBadge({ tone, children }: { tone: 'wait' | 'beta'; children: ReactNode }) {
  return (
    <span className="remote-badge" data-tone={tone}>
      {children}
    </span>
  )
}

/** Removing a device from everything at once, and from the relay account; asks twice to forget. */
function DeviceMenu({ entry, onChangeIcon }: { entry: DeviceEntry; onChangeIcon: () => void }) {
  const { t } = useTranslation()
  const forget = useRemoteStore((s) => s.forgetDevice)
  const removeFromAccount = useRemoteStore((s) => s.relayRemoveMac)
  const [confirm, setConfirm] = useState(false)
  const { deviceId, relayMac } = entry
  if (!deviceId && !relayMac) return null
  const name = entry.name || t('remote.account.unnamedMac')
  return (
    <Menu onOpenChange={(open) => open || setConfirm(false)}>
      <MenuTrigger asChild>
        <IconButton
          size="sm"
          label={t('remote.row.more', { name })}
          icon={<EllipsisIcon size={16} />}
        />
      </MenuTrigger>
      <MenuContent align="end">
        {deviceId ? <MenuItem onSelect={onChangeIcon}>{t('remote.icon.change')}</MenuItem> : null}
        {relayMac ? (
          <MenuItem onSelect={() => void removeFromAccount(relayMac.mailbox)}>
            {t('remote.detail.removeFromAccount')}
          </MenuItem>
        ) : null}
        {deviceId ? (
          <MenuItem
            className="text-destructive"
            onSelect={(event) => {
              if (confirm)
                return void forget({
                  deviceId,
                  linked: entry.link !== null,
                  used: entry.device !== null,
                  uses: entry.client !== null
                })
              event.preventDefault()
              setConfirm(true)
            }}
          >
            {t(confirm ? 'remote.row.forgetConfirm' : 'remote.row.forget')}
          </MenuItem>
        ) : null}
      </MenuContent>
    </Menu>
  )
}

/**
 * A device's icon with its online dot. With a device id it is a button that opens the icon
 * dialog; a Mac known only from the relay account keeps its default.
 */
export function DeviceIconButton({
  target,
  name,
  online,
  onOpen
}: {
  target: DeviceIconTarget
  name: string
  online: boolean | null
  onOpen: () => void
}) {
  const { t } = useTranslation()
  const icon = useDeviceIcon(target)
  const style = { '--owl-c': deviceColorVar(icon.color) } as CSSProperties
  const dot =
    online === null ? null : (
      <i className={`remote-status remote-status-${online ? 'online' : 'offline'}`} aria-hidden />
    )
  if (!target.deviceId)
    return (
      <span className="remote-device-icon" style={style}>
        <DeviceGlyphIcon icon={icon} size={16} />
        {dot}
      </span>
    )
  return (
    <button
      type="button"
      className="remote-device-icon"
      data-editable
      style={style}
      aria-label={t('remote.icon.changeFor', { name })}
      onClick={onOpen}
    >
      <DeviceGlyphIcon icon={icon} size={16} />
      <PencilIcon size={10} className="remote-device-icon-edit" />
      {dot}
    </button>
  )
}

/**
 * A device in one module: its icon with an online dot, name, the line this module cares about,
 * and this module's actions. `tone` marks a request waiting on the user, or a paused row.
 */
export function DeviceRow({
  hoverKey,
  kind,
  online,
  name,
  status,
  tone,
  entry,
  children
}: {
  hoverKey: string
  kind: DeviceKind
  online: boolean
  name: string
  status: string
  tone?: 'ask' | 'paused'
  /** Gives the row its ⋯ menu. */
  entry?: DeviceEntry
  children?: ReactNode
}) {
  const { hovered, setHovered } = useContext(DeviceHover)
  const [editing, setEditing] = useState(false)
  return (
    <li
      className="remote-row"
      data-tone={tone}
      data-hovered={hovered === hoverKey || undefined}
      onMouseEnter={() => setHovered(hoverKey)}
      onMouseLeave={() => setHovered(null)}
      onFocus={() => setHovered(hoverKey)}
      onBlur={() => setHovered(null)}
    >
      <DeviceIconButton
        target={{ deviceId: entry?.deviceId ?? null, key: entry?.key ?? hoverKey, kind }}
        name={name}
        online={online}
        onOpen={() => setEditing(true)}
      />
      <span className="remote-row-name">
        <strong>{name}</strong>
        <small>{status}</small>
      </span>
      <span className="remote-row-actions">
        {children}
        {entry ? <DeviceMenu entry={entry} onChangeIcon={() => setEditing(true)} /> : null}
      </span>
      {editing && entry?.deviceId ? (
        <DeviceIconDialog
          target={{ deviceId: entry.deviceId, key: entry.key, kind }}
          name={name}
          onClose={() => setEditing(false)}
        />
      ) : null}
    </li>
  )
}

/** The last line of a module: a quiet way to add one more device to it. */
export function AddRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="remote-add-row" onClick={onClick}>
      <span className="remote-device-icon" data-empty>
        <PlusIcon size={14} />
      </span>
      {label}
    </button>
  )
}
