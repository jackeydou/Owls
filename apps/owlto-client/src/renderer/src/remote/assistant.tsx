import {
  type AssistantAvatar as AssistantAvatarId,
  type AssistantIdentity,
  fallbackAssistant,
  resolveAssistant
} from '@owlto/sdk/shared/assistant'
import { cn } from '@renderer/lib/utils'
import barnHappy from '../../../../resources/assistant-avatars/barn-happy.svg'
import barnOpen from '../../../../resources/assistant-avatars/barn-open.svg'
import barnWink from '../../../../resources/assistant-avatars/barn-wink.svg'
import routerHappy from '../../../../resources/assistant-avatars/router-happy.svg'
import routerOpen from '../../../../resources/assistant-avatars/router-open.svg'
import routerWink from '../../../../resources/assistant-avatars/router-wink.svg'
import scopsHappy from '../../../../resources/assistant-avatars/scops-happy.svg'
import scopsOpen from '../../../../resources/assistant-avatars/scops-open.svg'
import scopsWink from '../../../../resources/assistant-avatars/scops-wink.svg'
import snowyHappy from '../../../../resources/assistant-avatars/snowy-happy.svg'
import snowyOpen from '../../../../resources/assistant-avatars/snowy-open.svg'
import snowyWink from '../../../../resources/assistant-avatars/snowy-wink.svg'
import { useAppStore } from '../app/store'
import { useFleetStore } from './fleet'
import { useRemoteStore } from './store'
import './assistant.css'

const AVATARS: Record<AssistantAvatarId, string> = {
  'router-open': routerOpen,
  'router-wink': routerWink,
  'router-happy': routerHappy,
  'barn-open': barnOpen,
  'barn-wink': barnWink,
  'barn-happy': barnHappy,
  'snowy-open': snowyOpen,
  'snowy-wink': snowyWink,
  'snowy-happy': snowyHappy,
  'scops-open': scopsOpen,
  'scops-wink': scopsWink,
  'scops-happy': scopsHappy
}

/** This Mac's name before the remote overview has loaded. */
const LOCAL_FALLBACK_NAME = 'Mac'

/** This Mac's assistant, from its own settings. */
export function useLocalAssistant(): AssistantIdentity {
  const settings = useAppStore((s) => s.settings.assistant)
  const language = useAppStore((s) => s.settings.language)
  const deviceId = useRemoteStore((s) => s.overview?.deviceId ?? null)
  const deviceName = useRemoteStore((s) => s.overview?.deviceName ?? LOCAL_FALLBACK_NAME)
  return resolveAssistant(settings, deviceId ?? 'local', deviceName, language)
}

/**
 * A device's assistant: this Mac's from its settings, a paired device's as it last said, or,
 * for a device that has not said (an older Owlto, or one not loaded yet), its device name.
 * `deviceId` null is this Mac.
 */
export function useAssistant(deviceId: string | null): AssistantIdentity {
  const local = useLocalAssistant()
  const localId = useRemoteStore((s) => s.overview?.deviceId ?? null)
  const told = useFleetStore((s) => (deviceId ? (s.remote[deviceId]?.assistant ?? null) : null))
  const name = useRemoteStore((s) => {
    if (!deviceId) return null
    const overview = s.overview
    return (
      overview?.devices.find((d) => d.deviceId === deviceId)?.name ??
      overview?.clients.find((c) => c.deviceId === deviceId)?.name ??
      null
    )
  })
  if (!deviceId || deviceId === localId) return local
  return told ?? fallbackAssistant(deviceId, name ?? deviceId)
}

/** An assistant's avatar. Decorative unless given a label; the name usually sits beside it. */
export function AssistantAvatar({
  assistant,
  size = 28,
  label,
  className
}: {
  assistant: Pick<AssistantIdentity, 'avatar'>
  size?: number
  label?: string
  className?: string
}) {
  return (
    <img
      className={cn('owl-assistant-avatar', className)}
      src={AVATARS[assistant.avatar]}
      width={size}
      height={size}
      alt={label ?? ''}
      aria-hidden={label ? undefined : true}
      draggable={false}
    />
  )
}

/** The avatar picture for an avatar id, for pickers that draw their own buttons. */
export function assistantAvatarSrc(avatar: AssistantAvatarId): string {
  return AVATARS[avatar]
}
