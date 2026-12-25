import {
  ASSISTANT_COLORS,
  type AssistantIdentity,
  type AssistantOwl,
  fallbackAssistant,
  resolveAssistant
} from '@owlto/sdk/shared/assistant'
import { cn } from '@renderer/lib/utils'
import barn from '../../../../resources/assistant-avatars/barn.svg'
import router from '../../../../resources/assistant-avatars/router.svg'
import scops from '../../../../resources/assistant-avatars/scops.svg'
import snowy from '../../../../resources/assistant-avatars/snowy.svg'
import { useAppStore } from '../app/store'
import { useFleetStore } from './fleet'
import { useRemoteStore } from './store'
import './assistant.css'

const OWLS: Record<AssistantOwl, string> = { router, barn, snowy, scops }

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

/** An assistant's avatar: its owl on its color. Decorative unless given a label; the name usually sits beside it. */
export function AssistantAvatar({
  assistant,
  size = 28,
  label,
  className
}: {
  assistant: Pick<AssistantIdentity, 'owl' | 'color'>
  size?: number
  label?: string
  className?: string
}) {
  return (
    <img
      className={cn('owl-assistant-avatar', className)}
      src={OWLS[assistant.owl]}
      data-assistant-owl={assistant.owl}
      width={size}
      height={size}
      style={{ backgroundColor: ASSISTANT_COLORS[assistant.color] }}
      alt={label ?? ''}
      aria-hidden={label ? undefined : true}
      draggable={false}
    />
  )
}

/** An owl's picture, drawn on a clear background, for pickers that draw their own buttons. */
export function assistantOwlSrc(owl: AssistantOwl): string {
  return OWLS[owl]
}
