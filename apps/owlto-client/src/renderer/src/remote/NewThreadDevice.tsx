import { CheckIcon, ChevronDownIcon } from '@renderer/components/ui/icons'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@renderer/components/ui/menu'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'
import { DeviceGlyphIcon, useDeviceIcon } from './device-icon'
import { useFleetMode } from './fleet'
import { useRemoteStore } from './store'
import { useViewingStore, viewingDevice } from './viewing'
import './device-filter.css'

type Choice = { id: string; name: string; online: boolean }

/**
 * Under a new thread's first message, with paired devices: the device the thread will run
 * on, which is the one the window shows. Picking another switches the window to it.
 */
export function NewThreadDevice() {
  const { t } = useTranslation()
  const fleet = useFleetMode()
  const overview = useRemoteStore((s) => s.overview)
  const viewing = useViewingStore((s) => s.deviceId)
  const choices = useMemo<Choice[]>(() => {
    if (!overview) return []
    return [
      {
        id: overview.deviceId,
        name: t('remote.thisMacNamed', { name: overview.deviceName }),
        online: true
      },
      ...[...overview.devices]
        .sort((a, b) => a.name.localeCompare(b.name) || a.deviceId.localeCompare(b.deviceId))
        .map((d) => ({ id: d.deviceId, name: d.name, online: d.status === 'online' }))
    ]
  }, [overview, t])
  if (!fleet || !overview || choices.length < 2) return null
  const currentId = viewing ?? overview.deviceId
  const current = choices.find((c) => c.id === currentId) ?? choices[0]
  const pick = async (id: string) => {
    const owner = id === overview.deviceId ? null : id
    if (viewingDevice() === owner) return
    await useAppStore.getState().viewDevice(owner)
    useAppStore.getState().newThread()
  }
  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          className="new-thread-device"
          aria-label={t('remote.newThread.choose', { name: current.name })}
          onPointerDown={(event) => event.preventDefault()}
        >
          <ChoiceIcon id={current.id} size={13} />
          <span>{t('remote.newThread.on', { name: current.name })}</span>
          <ChevronDownIcon size={12} aria-hidden />
        </button>
      </MenuTrigger>
      <MenuContent align="start" className="min-w-[200px]">
        {choices.map((choice) => (
          <MenuItem key={choice.id} disabled={!choice.online} onSelect={() => void pick(choice.id)}>
            <ChoiceIcon id={choice.id} size={14} />
            <span className="min-w-0 flex-1 truncate">{choice.name}</span>
            {choice.online ? null : (
              <small className="text-muted-foreground">{t('remote.status.offline')}</small>
            )}
            {choice.id === current.id ? <CheckIcon size={14} /> : null}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  )
}

function ChoiceIcon({ id, size }: { id: string; size: number }) {
  const icon = useDeviceIcon({ deviceId: id, key: id, kind: 'mac' })
  return <DeviceGlyphIcon icon={icon} size={size} />
}
