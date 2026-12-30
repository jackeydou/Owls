import { z } from 'zod'

/**
 * How each device that runs Owlto shows itself: its name and the Router owl on a background
 * color the user picks. The owl ids stay for the wire; every device now shows the Router owl.
 */
export const ASSISTANT_OWLS = ['router', 'barn', 'snowy', 'scops'] as const
export type AssistantOwl = (typeof ASSISTANT_OWLS)[number]
export const assistantOwlSchema = z.enum(ASSISTANT_OWLS)

/** The avatar background colors, from the app's own avatar palette. */
export const ASSISTANT_COLORS = {
  gray: '#8E96A3',
  blue: '#7C8CFF',
  sky: '#6CC4FF',
  green: '#2FAE8F',
  mint: '#5FB3A1',
  yellow: '#F2B544',
  butter: '#FFD66B',
  coral: '#E8785A',
  pink: '#FF9DB8',
  lavender: '#CFC8F2',
  navy: '#1F2A44'
} as const
export type AssistantColor = keyof typeof ASSISTANT_COLORS
const COLOR_IDS = Object.keys(ASSISTANT_COLORS) as [AssistantColor, ...AssistantColor[]]
export const assistantColorSchema = z.enum(COLOR_IDS)

export const DEVICE_NAME_LIMIT = 40

/**
 * This device as the user set it: the name other devices and the Router know it by, and its
 * avatar's background color. Null keeps the host name and the color picked from the device id.
 */
export const deviceSettingsSchema = z.object({
  name: z.string().trim().min(1).max(DEVICE_NAME_LIMIT).nullable(),
  color: assistantColorSchema.nullable()
})
export type DeviceSettings = z.infer<typeof deviceSettingsSchema>
export const defaultDeviceSettings: DeviceSettings = { name: null, color: null }

/**
 * A device as everyone sees it. The wire keeps the `owl` field, and `deviceName` equal to
 * `name`, so Owlto versions from before devices dropped their own owls still read it.
 */
export const assistantIdentitySchema = z.object({
  name: z.string().max(100),
  owl: assistantOwlSchema,
  color: assistantColorSchema,
  deviceName: z.string().max(100)
})
export type AssistantIdentity = z.infer<typeof assistantIdentitySchema>

/** A stable, well-spread index for a key, so a device keeps its default color. */
export function hashIndex(key: string, size: number): number {
  let hash = 2166136261
  for (let index = 0; index < key.length; index++) {
    hash ^= key.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0) % size
}

/** The avatar color of a device the user did not pick one for, the same on every device. */
export function defaultDeviceColor(deviceId: string): AssistantColor {
  return COLOR_IDS[hashIndex(`color:${deviceId}`, COLOR_IDS.length)]
}

/** How a device shows itself, from its settings, its id, and its host name. */
export function resolveDevice(
  settings: DeviceSettings,
  deviceId: string,
  hostName: string
): AssistantIdentity {
  const name = settings.name ?? hostName
  return {
    name,
    owl: 'router',
    color: settings.color ?? defaultDeviceColor(deviceId),
    deviceName: name
  }
}

/**
 * A device that has not said how it shows itself, such as an older Owlto or a Mac known only
 * from the relay account: its device name and default color.
 */
export function fallbackDevice(deviceId: string, deviceName: string): AssistantIdentity {
  return { name: deviceName, owl: 'router', color: defaultDeviceColor(deviceId), deviceName }
}
