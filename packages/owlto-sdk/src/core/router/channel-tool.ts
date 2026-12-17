import { z } from 'zod'
import { CHANNEL_INSTRUCTIONS_LIMIT } from '../../shared/router.js'
import { defineTool, type RouterTool } from './tools.js'

const updateChannelInput = z
  .object({
    instructions: z
      .string()
      .trim()
      .min(1)
      .max(CHANNEL_INSTRUCTIONS_LIMIT)
      .describe(
        "The channel's full new instructions, in Markdown, replacing the old ones: what the channel is for and the user's standing rules for every thread in it. Write them as rules to follow, in the user's language, and keep what still holds from the old ones."
      )
  })
  .strict()

/** Lets a channel thread's Router save the channel's instructions after the user agrees. */
export function updateChannelTool(
  run: (input: z.infer<typeof updateChannelInput>) => unknown
): RouterTool {
  return defineTool(
    'update_channel_instructions',
    'Update channel instructions',
    'Replace the instructions of the channel this thread is in. Every thread in the channel reads them. Use it when setting up a new channel once you understand what it is for, or when the user asks to change how the channel works. Never use it for a one-off request about the current task.',
    updateChannelInput,
    run
  )
}
