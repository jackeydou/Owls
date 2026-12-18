import type { AssistantIdentity } from '@owlto/sdk/shared/assistant'
import { CheckIcon, ChevronDownIcon, SettingsIcon } from '@renderer/components/ui/icons'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger
} from '@renderer/components/ui/menu'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'
import { AssistantAvatar, useAssistant } from './assistant'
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
          status: d.status,
          activity: activityOf(remote[d.deviceId])
        })
      )
    return [
      { owner: null, key: overview.deviceId, status: 'online', activity: activityOf(local) },
      ...others
    ]
  }, [overview, local, remote])
}

/**
 * The top of the left sidebar with paired Macs: the Mac whose Router the window shows, as its
 * assistant. Its menu switches the window to another Mac, the way the iPhone app's device chip
 * does. A dot says another Mac has something waiting on the user.
 */
export function DeviceSwitcher() {
  const { t } = useTranslation()
  const fleet = useFleetMode()
  const devices = useSwitcherDevices()
  const viewing = useViewingStore((s) => s.deviceId)
  const shown = useAssistant(viewing)
  const waitingElsewhere = devices.some((d) => d.owner !== viewing && d.activity === 'wait')
  if (!fleet || devices.length < 2) return null
  return (
    <Menu modal={false}>
      <MenuTrigger asChild>
        <button
          type="button"
          className="router-sidebar-item device-switcher"
          aria-label={t('remote.switcher.label', { name: shown.name })}
        >
          <span className="device-switcher-avatar">
            <AssistantAvatar assistant={shown} size={22} />
            {waitingElsewhere ? <i className="wait" aria-hidden /> : null}
          </span>
          <span>{shown.name}</span>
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

function SwitcherRow({ device, current }: { device: SwitcherDevice; current: boolean }) {
  const { t } = useTranslation()
  const assistant = useAssistant(device.owner)
  const offline = device.status === 'offline'
  const sub = subtitle(t, assistant, device)
  return (
    <MenuItem
      className="device-switcher-row"
      disabled={offline}
      aria-current={current || undefined}
      onSelect={() => {
        if (!current) void useAppStore.getState().viewDevice(device.owner)
      }}
    >
      <AssistantAvatar assistant={assistant} size={24} />
      <span className="device-switcher-names">
        <span>{assistant.name}</span>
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

/**
 * "MacBook Pro · This Mac", "Mac mini · Offline": the device under its assistant's name. An
 * assistant that still carries its device's name leaves the device out.
 */
function subtitle(
  t: (key: string) => string,
  assistant: AssistantIdentity,
  device: SwitcherDevice
): string {
  const state =
    device.owner === null
      ? t('remote.switcher.thisMac')
      : device.status === 'online'
        ? null
        : t(`remote.status.${device.status}`)
  const named = assistant.name === assistant.deviceName ? null : assistant.deviceName
  return [named, state].filter(Boolean).join(' · ')
}
