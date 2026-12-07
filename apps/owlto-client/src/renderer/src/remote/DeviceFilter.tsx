import { CheckIcon } from '@renderer/components/ui/icons'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@renderer/components/ui/menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { type CSSProperties, type MouseEvent, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { DeviceGlyphIcon, deviceColorVar, useDeviceIcon } from './device-icon'
import { type FleetThread, type FleetThreadState, useFleetStore } from './fleet'
import { useRemoteStore } from './store'
import './device-filter.css'

/** Devices shown as their own button; the rest open from "+N", busiest first. */
const SHOWN = 4

type FilterDevice = {
  id: string
  name: string
  online: boolean
  activity: FleetThreadState
}

/** Picks the one, several, or all devices whose threads the list shows. */
export function DeviceFilter({ threads }: { threads: FleetThread[] }) {
  const { t } = useTranslation()
  const overview = useRemoteStore((s) => s.overview)
  const filter = useFleetStore((s) => s.filter)
  const setFilter = useFleetStore((s) => s.setFilter)
  const devices = useMemo<FilterDevice[]>(() => {
    if (!overview) return []
    const activity = (owner: string | null): FleetThreadState => {
      const states = threads.filter((x) => x.owner === owner).map((x) => x.state)
      return states.includes('wait') ? 'wait' : states.includes('run') ? 'run' : null
    }
    const others = [...overview.devices]
      .sort((a, b) => a.name.localeCompare(b.name) || a.deviceId.localeCompare(b.deviceId))
      .map((d) => ({
        id: d.deviceId,
        name: d.name,
        online: d.status === 'online',
        activity: activity(d.deviceId)
      }))
    return [
      { id: overview.deviceId, name: overview.deviceName, online: true, activity: activity(null) },
      ...others
    ]
  }, [overview, threads])
  if (!overview || devices.length < 2) return null
  // Busy devices stay in reach when there are more than fit.
  const rank = (d: FilterDevice) => (d.activity === 'wait' ? 0 : d.activity === 'run' ? 1 : 2)
  const shown =
    devices.length <= SHOWN + 1
      ? devices
      : [
          devices[0],
          ...devices
            .slice(1)
            .sort((a, b) => rank(a) - rank(b))
            .slice(0, SHOWN - 1)
        ]
  const hidden = devices.filter((d) => !shown.includes(d))
  const toggle = (id: string, only: boolean) => {
    if (only || !filter) return setFilter([id])
    if (filter.includes(id)) return setFilter(filter.filter((x) => x !== id))
    setFilter([...filter, id])
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: a strip of toggle buttons, not a fieldset of form controls.
    <div className="device-filter" role="group" aria-label={t('remote.filter.label')}>
      <button
        type="button"
        className="device-filter-all"
        aria-pressed={!filter}
        onClick={() => setFilter(null)}
      >
        {t('remote.filter.all')}
      </button>
      <span className="device-filter-rule" aria-hidden />
      {shown.map((device) => (
        <FilterButton
          key={device.id}
          device={device}
          thisMac={device.id === overview.deviceId}
          pressed={filter?.includes(device.id) ?? false}
          filtering={filter !== null}
          onToggle={(event) => toggle(device.id, event.altKey)}
        />
      ))}
      {hidden.length ? (
        <Menu>
          <MenuTrigger asChild>
            <button
              type="button"
              className="device-filter-more"
              aria-label={t('remote.filter.more', { count: hidden.length })}
            >
              +{hidden.length}
            </button>
          </MenuTrigger>
          <MenuContent align="start" className="min-w-[200px]">
            {hidden.map((device) => (
              <MenuItem
                key={device.id}
                onSelect={(event) => {
                  event.preventDefault()
                  toggle(device.id, false)
                }}
              >
                <HiddenDevice device={device} />
                {filter?.includes(device.id) ? <CheckIcon size={14} /> : null}
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
      ) : null}
    </div>
  )
}

function FilterButton({
  device,
  thisMac,
  pressed,
  filtering,
  onToggle
}: {
  device: FilterDevice
  thisMac: boolean
  pressed: boolean
  filtering: boolean
  onToggle: (event: MouseEvent) => void
}) {
  const { t } = useTranslation()
  const icon = useDeviceIcon({ deviceId: device.id, key: device.id, kind: 'mac' })
  const name = thisMac ? t('remote.thisMacNamed', { name: device.name }) : device.name
  const state = !device.online
    ? t('remote.status.offline')
    : device.activity === 'wait'
      ? t('remote.filter.waiting')
      : device.activity === 'run'
        ? t('remote.filter.running')
        : null
  const label = state ? `${name} · ${state}` : name
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="device-filter-device"
          aria-pressed={pressed}
          aria-label={label}
          data-offline={!device.online || undefined}
          style={{ '--owl-c': deviceColorVar(icon.color) } as CSSProperties}
          onClick={onToggle}
        >
          <DeviceGlyphIcon icon={icon} size={15} muted={filtering && !pressed} />
          {device.activity ? (
            <i className={`device-filter-dot ${device.activity}`} aria-hidden />
          ) : null}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  )
}

function HiddenDevice({ device }: { device: FilterDevice }) {
  const icon = useDeviceIcon({ deviceId: device.id, key: device.id, kind: 'mac' })
  return (
    <>
      <DeviceGlyphIcon icon={icon} size={14} />
      <span className="min-w-0 flex-1 truncate">{device.name}</span>
    </>
  )
}
