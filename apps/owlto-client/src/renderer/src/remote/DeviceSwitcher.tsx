import { CheckIcon, ChevronDownIcon, SettingsIcon } from '@renderer/components/ui/icons'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger
} from '@renderer/components/ui/menu'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'
import {
  type DeviceThreads,
  type FleetThreadState,
  threadState,
  useFleetMode,
  useFleetStore
} from './fleet'
import { useRemoteStore } from './store'
import { useViewingStore } from './viewing'
import './device-switcher.css'

type SwitcherDevice = {
  /** The device as the backend names it: null for this Mac. */
  owner: string | null
  key: string
  name: string
  status: 'online' | 'connecting' | 'offline'
  activity: FleetThreadState
}

/** The busiest state among a device's threads. */
function activityOf(threads: DeviceThreads | null | undefined): FleetThreadState {
  if (!threads) return null
  const states = threads.routers.map((router) => threadState(router, threads.workers))
  return states.includes('wait') ? 'wait' : states.includes('run') ? 'run' : null
}

/** This Mac first, then the paired Macs it drives, by name. */
function useSwitcherDevices(): SwitcherDevice[] {
  const overview = useRemoteStore((s) => s.overview)
  const local = useFleetStore((s) => s.local)
  const remote = useFleetStore((s) => s.remote)
  return useMemo(() => {
    if (!overview) return []
    const others = [...overview.devices]
      .sort((a, b) => a.name.localeCompare(b.name) || a.deviceId.localeCompare(b.deviceId))
      .map(
        (d): SwitcherDevice => ({
          owner: d.deviceId,
          key: d.deviceId,
          name: d.name,
          status: d.status,
          activity: activityOf(remote[d.deviceId])
        })
      )
    return [
      {
        owner: null,
        key: overview.deviceId,
        name: overview.deviceName,
        status: 'online',
        activity: activityOf(local)
      },
      ...others
    ]
  }, [overview, local, remote])
}

/**
 * The top of the left sidebar with paired Macs: the name of the Mac whose Router the window
 * shows. Its menu switches the window to another Mac, the way the iPhone app's device chip
 * does. A dot says another Mac has something waiting on the user.
 */
export function DeviceSwitcher() {
  const { t } = useTranslation()
  const fleet = useFleetMode()
  const devices = useSwitcherDevices()
  const viewing = useViewingStore((s) => s.deviceId)
  const shown = devices.find((d) => d.owner === viewing)
  const waitingElsewhere = devices.some((d) => d.owner !== viewing && d.activity === 'wait')
  if (!fleet || !shown || devices.length < 2) return null
  return (
    <Menu modal={false}>
      <MenuTrigger asChild>
        <button
          type="button"
          className="router-sidebar-item device-switcher"
          aria-label={t('remote.switcher.label', { name: shown.name })}
        >
          <span>{shown.name}</span>
          {waitingElsewhere ? <i className="wait" aria-hidden /> : null}
          <ChevronDownIcon size={14} />
        </button>
      </MenuTrigger>
      <MenuContent align="start" className="device-switcher-menu min-w-[240px]">
        <MenuLabel>{t('remote.switcher.title')}</MenuLabel>
        {devices.map((device) => (
          <SwitcherRow key={device.key} device={device} current={device.owner === viewing} />
        ))}
        <MenuSeparator />
        <MenuItem onSelect={() => useAppStore.getState().showSettings('devices')}>
          <SettingsIcon size={15} />
          {t('remote.switcher.manage')}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

/**
 * One device in the menu. An offline Mac reconnects when picked, and the menu stays open so
 * the row can show how that went; once it is back, picking it opens it as usual.
 */
function SwitcherRow({ device, current }: { device: SwitcherDevice; current: boolean }) {
  const { t } = useTranslation()
  const reconnect = useRemoteStore((s) => s.reconnectDevice)
  const [retry, setRetry] = useState<'idle' | 'pending' | 'failed'>('idle')
  const offline = device.status === 'offline'
  const sub =
    retry === 'pending'
      ? t('remote.status.connecting')
      : offline
        ? t(retry === 'failed' ? 'remote.switcher.stillOffline' : 'remote.switcher.reconnect')
        : subtitle(t, device)
  return (
    <MenuItem
      className="device-switcher-row"
      disabled={retry === 'pending'}
      aria-current={current || undefined}
      onSelect={(event) => {
        if (offline && device.owner) {
          event.preventDefault()
          const owner = device.owner
          setRetry('pending')
          void reconnect(owner).then((online) => setRetry(online ? 'idle' : 'failed'))
          return
        }
        if (!current) void useAppStore.getState().viewDevice(device.owner)
      }}
    >
      <span className="device-switcher-names">
        <span>{device.name}</span>
        {sub ? <small>{sub}</small> : null}
      </span>
      {device.activity ? (
        <i
          className={device.activity}
          role="img"
          aria-label={t(`remote.switcher.${device.activity}`)}
        />
      ) : null}
      {current ? <CheckIcon size={15} /> : null}
    </MenuItem>
  )
}

/** "This Mac", "Offline", "Connecting"; nothing for a paired Mac that is online. */
function subtitle(t: (key: string) => string, device: SwitcherDevice): string | null {
  if (device.owner === null) return t('remote.switcher.thisMac')
  return device.status === 'online' ? null : t(`remote.status.${device.status}`)
}
