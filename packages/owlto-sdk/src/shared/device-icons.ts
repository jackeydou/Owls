import { z } from 'zod'

/**
 * How a device looks wherever Owlto tells devices apart: the thread list, the map, and
 * Settings → Devices. The user picks a glyph and a color per device on this Mac; a device
 * without a choice gets `defaultDeviceIcon`. Green and amber stay out of the palette: they
 * already mean running and waiting.
 */
export const DEVICE_GLYPHS = [
  'desktop',
  'laptop',
  'mini',
  'imac',
  'studio',
  'tower',
  'server',
  'terminal',
  'home',
  'briefcase',
  'phone'
] as const
export type DeviceGlyph = (typeof DEVICE_GLYPHS)[number]

export const DEVICE_COLORS = ['graphite', 'blue', 'purple', 'brown', 'indigo', 'rose'] as const
export type DeviceColor = (typeof DEVICE_COLORS)[number]

export const deviceIconSchema = z
  .object({ glyph: z.enum(DEVICE_GLYPHS), color: z.enum(DEVICE_COLORS) })
  .strict()
export type DeviceIcon = z.infer<typeof deviceIconSchema>

/** What a device is, as far as Owlto can tell: only a phone registers for notifications. */
export type DeviceIconKind = 'mac' | 'phone' | 'unknown'

/** Colors handed out to other devices by default; graphite stays this Mac's. */
const OTHER_COLORS: readonly DeviceColor[] = ['blue', 'purple', 'brown', 'indigo', 'rose']

/** A stable, well-spread index for a device id, so a device keeps its default color. */
function hashIndex(key: string, size: number): number {
  let hash = 2166136261
  for (let index = 0; index < key.length; index++) {
    hash ^= key.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0) % size
}

/**
 * The icon of a device the user did not set one for. This Mac is a graphite desktop; another
 * device gets a glyph from its kind and a color from its id, so it looks the same everywhere.
 */
export function defaultDeviceIcon(
  key: string,
  kind: DeviceIconKind,
  thisDevice: boolean
): DeviceIcon {
  if (thisDevice) return { glyph: 'desktop', color: 'graphite' }
  const glyph: DeviceGlyph = kind === 'phone' ? 'phone' : kind === 'mac' ? 'laptop' : 'desktop'
  return { glyph, color: OTHER_COLORS[hashIndex(key, OTHER_COLORS.length)] }
}
