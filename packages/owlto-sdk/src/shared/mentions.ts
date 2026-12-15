import { z } from 'zod'

export const mentionKindSchema = z.enum(['project', 'worker', 'agent', 'card'])
export type MentionKind = z.infer<typeof mentionKindSchema>

/**
 * Something a message named with `@`, kept in the order it was typed. The message text holds
 * it as `@label`; the thread shows each one as a chip in that place.
 */
export const mentionChipSchema = z.object({
  kind: mentionKindSchema,
  id: z.string().min(1).max(128),
  label: z.string().min(1).max(200)
})
export type MentionChip = z.infer<typeof mentionChipSchema>

/** Most chips one message keeps for showing; the rest read as plain `@label` text. */
export const MENTION_CHIP_LIMIT = 40
