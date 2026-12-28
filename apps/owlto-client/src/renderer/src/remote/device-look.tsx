import {
  ASSISTANT_COLORS,
  type AssistantIdentity,
  fallbackDevice,
  resolveDevice
} from '@owlto/sdk/shared/assistant'
import { cn } from '@renderer/lib/utils'
import { OWL_HEADS } from '../app/OwlAvatar'
import { useAppStore } from '../app/store'
import { useFleetStore } from './fleet'
import { useRemoteStore } from './store'
import './device-look.css'

/** How a device shows itself: its name and its avatar color. */
export type DeviceLook = Pick<AssistantIdentity, 'name' | 'color'>

/** This Mac's name before the remote overview has loaded. */
const LOCAL_FALLBACK_NAME = 'Mac'

/** This Mac's look, from its own settings. */
export function useLocalDeviceLook(): DeviceLook {
  const settings = useAppStore((s) => s.settings.device)
  const deviceId = useRemoteStore((s) => s.overview?.deviceId ?? null)
  const deviceName = useRemoteStore((s) => s.overview?.deviceName ?? LOCAL_FALLBACK_NAME)
  return resolveDevice(settings, deviceId ?? 'local', deviceName)
}

/**
 * A device's look: this Mac's from its settings, a paired device's as it last said, or, for a
 * device that has not said (an older Owlto, or one not loaded yet), its device name.
 * `deviceId` null is this Mac. A device from an older Owlto may still say an assistant name;
 * its device name is shown instead.
 */
export function useDeviceLook(deviceId: string | null): DeviceLook {
  const local = useLocalDeviceLook()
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
  if (told) return { name: told.deviceName, color: told.color }
  return fallbackDevice(deviceId, name ?? deviceId)
}

/** A device's avatar: the Router owl on the device's color. Decorative unless given a label; the name usually sits beside it. */
export function DeviceAvatar({
  device,
  size = 28,
  label,
  className
}: {
  device: Pick<DeviceLook, 'color'>
  size?: number
  label?: string
  className?: string
}) {
  return (
    <img
      className={cn('owl-device-avatar', className)}
      src={OWL_HEADS.router}
      width={size}
      height={size}
      style={{ backgroundColor: ASSISTANT_COLORS[device.color] }}
      alt={label ?? ''}
      aria-hidden={label ? undefined : true}
      draggable={false}
    />
  )
}
