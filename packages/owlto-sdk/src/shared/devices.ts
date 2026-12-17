import { z } from 'zod'
import { assistantIdentitySchema } from './assistant.js'

/**
 * What one Mac tells the Macs that drive it about itself, so their Routers know which
 * projects and mini apps live there: names and descriptions only, never paths.
 */
export const DEVICE_TEXT_LIMIT = 200
export const DEVICE_LIST_LIMIT = 100
export const deviceDirectorySchema = z.object({
  /** The Mac's assistant; missing from an older Owlto. */
  assistant: assistantIdentitySchema.optional(),
  projects: z
    .array(
      z.object({
        name: z.string().max(DEVICE_TEXT_LIMIT),
        description: z.string().max(DEVICE_TEXT_LIMIT)
      })
    )
    .max(DEVICE_LIST_LIMIT),
  miniapps: z.array(z.string().max(DEVICE_TEXT_LIMIT)).max(DEVICE_LIST_LIMIT)
})
export type DeviceDirectory = z.infer<typeof deviceDirectorySchema>

/**
 * On a `handoff` item: the Router found that a message belongs on another of the user's
 * Macs. The thread shows a button that sends the message there.
 */
export const handoffItemSchema = z.object({
  deviceId: z.string(),
  /** The device's name when the Router suggested it. */
  name: z.string(),
  /** The user message to send there, in the same thread. */
  itemId: z.string()
})
export type HandoffItem = z.infer<typeof handoffItemSchema>
