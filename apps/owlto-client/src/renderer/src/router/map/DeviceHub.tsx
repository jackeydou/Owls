import { PencilIcon, SettingsIcon } from '@renderer/components/ui/icons'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger
} from '@renderer/components/ui/menu'
import { type CSSProperties, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { MapNode, MapTerritory } from '../../../../shared/worker-map'
import { useAppStore } from '../../app/store'
import {
  DeviceGlyphIcon,
  DeviceIconDialog,
  type DeviceIconTarget,
  deviceColorVar,
  useDeviceIcon
} from '../../remote/device-icon'
import { setDeviceFilter, useDeviceFilter } from '../../remote/fleet'
import { useRemoteStore } from '../../remote/store'

type DeviceNode = Extract<MapNode, { kind: 'device' }>

const targetOf = (deviceId: string): DeviceIconTarget & { deviceId: string } => ({
  deviceId,
  key: deviceId,
  kind: 'mac'
})

/** The name a device goes by on the map; this Mac says so. */
function useDeviceName(deviceId: string): string {
  const { t } = useTranslation()
  const overview = useRemoteStore((s) => s.overview)
  if (overview?.deviceId === deviceId)
    return t('remote.thisMacNamed', { name: overview.deviceName })
  return overview?.devices.find((d) => d.deviceId === deviceId)?.name ?? deviceId
}

/**
 * A device's hub between the center and its projects. A click opens its options: show only
 * this device (or all again), change its icon, or open its details in Settings → Devices.
 */
export function DeviceHub({ node }: { node: DeviceNode }) {
  const { t } = useTranslation()
  const target = targetOf(node.deviceId)
  const icon = useDeviceIcon(target)
  const name = useDeviceName(node.deviceId)
  const filter = useDeviceFilter()
  const only = filter?.length === 1 && filter[0] === node.deviceId
  const showSettings = useAppStore((s) => s.showSettings)
  const [editing, setEditing] = useState(false)
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <button
            type="button"
            className="map-hub"
            tabIndex={-1}
            aria-label={t('remote.map.menu', { name })}
            style={{ '--owl-c': deviceColorVar(icon.color) } as CSSProperties}
          >
            <DeviceGlyphIcon icon={icon} size={20} />
            <i className={node.online ? 'map-hub-dot on' : 'map-hub-dot'} aria-hidden />
          </button>
        </MenuTrigger>
        <MenuContent align="start" className="min-w-[200px]">
          <MenuItem onSelect={() => setDeviceFilter(only ? null : [node.deviceId])}>
            <DeviceGlyphIcon icon={icon} size={14} />
            {t(only ? 'remote.map.all' : 'remote.map.only')}
          </MenuItem>
          <MenuItem onSelect={() => setEditing(true)}>
            <PencilIcon size={14} />
            {t('remote.icon.change')}
          </MenuItem>
          <MenuSeparator />
          <MenuItem
            onSelect={() => {
              const thisMac = useRemoteStore.getState().overview?.deviceId === node.deviceId
              useRemoteStore.getState().showDetail(thisMac ? null : node.deviceId)
              showSettings('devices')
            }}
          >
            <SettingsIcon size={14} />
            {t('remote.map.settings')}
          </MenuItem>
        </MenuContent>
      </Menu>
      {/* Outside the node, so clicks in the dialog never reach the map's own handlers. */}
      {editing
        ? createPortal(
            <DeviceIconDialog target={target} name={name} onClose={() => setEditing(false)} />,
            document.body
          )
        : null}
    </>
  )
}

/** The tinted area behind one device's hub and projects, labeled with its icon and name. */
function Territory({ territory, online }: { territory: MapTerritory; online: boolean }) {
  const { t } = useTranslation()
  const icon = useDeviceIcon(targetOf(territory.device))
  const name = useDeviceName(territory.device)
  return (
    <div
      className={online ? 'map-territory' : 'map-territory offline'}
      style={
        {
          '--owl-c': deviceColorVar(icon.color),
          width: territory.width,
          height: territory.height,
          transform: `translate(${territory.x}px, ${territory.y}px)`
        } as CSSProperties
      }
    >
      <span className="map-territory-label">
        <DeviceGlyphIcon icon={icon} size={13} />
        <span>{name}</span>
        {online ? null : <em>{t('remote.map.offline')}</em>}
      </span>
    </div>
  )
}

export function MapTerritories({
  territories,
  nodes
}: {
  territories: MapTerritory[]
  nodes: MapNode[]
}) {
  if (!territories.length) return null
  const offline = new Set(
    nodes.flatMap((n) => (n.kind === 'device' && !n.online ? [n.deviceId] : []))
  )
  return (
    <div className="map-territories" aria-hidden="true">
      {territories.map((territory) => (
        <Territory
          key={territory.device}
          territory={territory}
          online={!offline.has(territory.device)}
        />
      ))}
    </div>
  )
}
