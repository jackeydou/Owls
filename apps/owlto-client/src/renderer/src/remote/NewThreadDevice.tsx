import type { Router } from '@owlto/sdk/shared/app'
import type { AssistantIdentity } from '@owlto/sdk/shared/assistant'
import { CheckIcon, ChevronDownIcon } from '@renderer/components/ui/icons'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@renderer/components/ui/menu'
import type { TFunction } from 'i18next'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'
import { AssistantAvatar, useAssistant } from './assistant'
import { useFleetMode } from './fleet'
import { useRemoteStore } from './store'
import { useViewingStore, viewingDevice } from './viewing'
import './device-filter.css'

type Choice = { id: string; name: string; online: boolean }

/**
 * In a new thread's bar, with paired devices: the device the thread will run on, which is
 * the one the window shows. Picking another switches the window to that device's new thread.
 * A started thread shows the device it runs on, which never changes.
 */
export function NewThreadDevice({ router }: { router?: Router }) {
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
  const currentId = router?.deviceId ?? viewing ?? overview?.deviceId ?? null
  const currentName = assistantLabel(t, useAssistant(currentId))
  if (!fleet || !overview || choices.length < 2) return null
  const current = choices.find((c) => c.id === currentId) ?? choices[0]
  if (router)
    return (
      <span className="new-thread-device locked">
        <ChoiceIcon id={current.id} size={16} />
        <span>{t('remote.newThread.on', { name: currentName })}</span>
      </span>
    )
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
          aria-label={t('remote.newThread.choose', { name: currentName })}
        >
          <ChoiceIcon id={current.id} size={16} />
          <span>{t('remote.newThread.on', { name: currentName })}</span>
          <ChevronDownIcon size={12} aria-hidden />
        </button>
      </MenuTrigger>
      <MenuContent align="start" className="min-w-[200px]">
        {choices.map((choice) => (
          <MenuItem key={choice.id} disabled={!choice.online} onSelect={() => void pick(choice.id)}>
            <ChoiceIcon id={choice.id} size={18} />
            <span className="min-w-0 flex-1 truncate">
              <ChoiceName id={choice.id} />
            </span>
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
  const assistant = useAssistant(id)
  return <AssistantAvatar assistant={assistant} size={size} />
}

/** A device's assistant by name, with the device it runs on when that differs. */
function assistantLabel(t: TFunction, assistant: AssistantIdentity): string {
  return assistant.name === assistant.deviceName
    ? assistant.name
    : t('remote.assistantOn', { name: assistant.name, device: assistant.deviceName })
}

function ChoiceName({ id }: { id: string }) {
  const { t } = useTranslation()
  return <>{assistantLabel(t, useAssistant(id))}</>
}
