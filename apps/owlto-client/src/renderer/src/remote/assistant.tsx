import {
  type AssistantAvatar as AssistantAvatarId,
  type AssistantIdentity,
  fallbackAssistant,
  resolveAssistant
} from '@owlto/sdk/shared/assistant'
import { cn } from '@renderer/lib/utils'
import duoCream from '../../../../resources/assistant-avatars/duo-cream.svg'
import duoNight from '../../../../resources/assistant-avatars/duo-night.svg'
import duoWhite from '../../../../resources/assistant-avatars/duo-white.svg'
import leanCream from '../../../../resources/assistant-avatars/lean-cream.svg'
import leanNight from '../../../../resources/assistant-avatars/lean-night.svg'
import leanWhite from '../../../../resources/assistant-avatars/lean-white.svg'
import trioCream from '../../../../resources/assistant-avatars/trio-cream.svg'
import trioNight from '../../../../resources/assistant-avatars/trio-night.svg'
import trioWhite from '../../../../resources/assistant-avatars/trio-white.svg'
import { useAppStore } from '../app/store'
import { useFleetStore } from './fleet'
import { useRemoteStore } from './store'
import './assistant.css'

const AVATARS: Record<AssistantAvatarId, string> = {
  'lean-cream': leanCream,
  'lean-night': leanNight,
  'lean-white': leanWhite,
  'duo-cream': duoCream,
  'duo-night': duoNight,
  'duo-white': duoWhite,
  'trio-cream': trioCream,
  'trio-night': trioNight,
  'trio-white': trioWhite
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
