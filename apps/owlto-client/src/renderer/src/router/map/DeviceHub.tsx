import type { MapNode, MapTerritory } from '@owlto/sdk/shared/worker-map'
import { PencilIcon, SettingsIcon } from '@renderer/components/ui/icons'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger
} from '@renderer/components/ui/menu'
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../../app/store'
import { AssistantAvatar, useAssistant } from '../../remote/assistant'
import { type DeviceIconTarget, deviceColorVar, useDeviceIcon } from '../../remote/device-icon'
import { setDeviceFilter, useDeviceFilter } from '../../remote/fleet'
import { useRemoteStore } from '../../remote/store'

type DeviceNode = Extract<MapNode, { kind: 'device' }>

const targetOf = (deviceId: string): DeviceIconTarget & { deviceId: string } => ({
  deviceId,
  key: deviceId,
  kind: 'mac'
})

/** The name a device goes by on the map: its assistant's, with the device when that differs. */
function useDeviceName(deviceId: string): string {
  const { t } = useTranslation()
  const assistant = useAssistant(deviceId)
  return assistant.name === assistant.deviceName
    ? assistant.name
    : t('remote.assistantOn', { name: assistant.name, device: assistant.deviceName })
}

/**
 * A device's hub between the center and its projects: its assistant. A click opens its
 * options: show only this device (or all again), edit this Mac's assistant, or open the
 * device's details in Settings → Devices.
 */
export function DeviceHub({ node }: { node: DeviceNode }) {
  const { t } = useTranslation()
  const icon = useDeviceIcon(targetOf(node.deviceId))
  const assistant = useAssistant(node.deviceId)
  const name = useDeviceName(node.deviceId)
  const filter = useDeviceFilter()
  const only = filter?.length === 1 && filter[0] === node.deviceId
  const showSettings = useAppStore((s) => s.showSettings)
  const thisMac = useRemoteStore((s) => s.overview?.deviceId === node.deviceId)
  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          className="map-hub"
          tabIndex={-1}
          aria-label={t('remote.map.menu', { name })}
          style={{ '--owl-c': deviceColorVar(icon.color) } as CSSProperties}
        >
          <AssistantAvatar assistant={assistant} size={40} />
          <i className={node.online ? 'map-hub-dot on' : 'map-hub-dot'} aria-hidden />
        </button>
      </MenuTrigger>
      <MenuContent align="start" className="min-w-[200px]">
        <MenuItem onSelect={() => setDeviceFilter(only ? null : [node.deviceId])}>
          <AssistantAvatar assistant={assistant} size={16} />
          {t(only ? 'remote.map.all' : 'remote.map.only')}
        </MenuItem>
        {thisMac ? (
          <MenuItem onSelect={() => showSettings('general')}>
            <PencilIcon size={14} />
            {t('remote.map.editAssistant')}
          </MenuItem>
        ) : null}
        <MenuSeparator />
        <MenuItem
          onSelect={() => {
            useRemoteStore.getState().showDetail(thisMac ? null : node.deviceId)
            showSettings('devices')
          }}
        >
          <SettingsIcon size={14} />
          {t('remote.map.settings')}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

/** The tinted area behind one device's hub and projects, labeled with its icon and name. */
function Territory({ territory, online }: { territory: MapTerritory; online: boolean }) {
  const { t } = useTranslation()
  const icon = useDeviceIcon(targetOf(territory.device))
  const assistant = useAssistant(territory.device)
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
        <AssistantAvatar assistant={assistant} size={16} />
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
