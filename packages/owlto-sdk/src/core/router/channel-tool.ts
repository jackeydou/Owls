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

const channelRef = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .describe("The channel's id from the Channels list, or its name.")

const readChannelInput = z.object({ channel: channelRef }).strict()

/** Lets the main thread's Router read a channel's instructions and recent threads. */
export function readChannelTool(
  run: (input: z.infer<typeof readChannelInput>) => unknown
): RouterTool {
  return defineTool(
    'read_channel',
    'Read channel',
    "Read one of the user's channels, listed under Channels: its full instructions (null when not set up yet) and its most recent threads with their status, workers, and latest messages. Use it to tell whether a task belongs there, or before send_to_channel.",
    readChannelInput,
    run
  )
}

const sendToChannelInput = z
  .object({
    channel: channelRef,
    text: z
      .string()
      .trim()
      .min(1)
      .max(8000)
      .describe(
        "What the channel should do, written as the user's request with everything it needs: the channel's threads cannot read this thread."
      )
  })
  .strict()

/** Lets the main thread's Router send work to one of the user's channels. */
export function sendToChannelTool(
  run: (input: z.infer<typeof sendToChannelInput>) => unknown
): RouterTool {
  return defineTool(
    'send_to_channel',
    'Send to channel',
    "Send a message to one of the user's channels, listed under Channels. The channel's message router puts it in one of its threads or starts a new one, whose Router works on it with the channel's instructions. Use it when the user asks to send or hand work to a channel, or when a task plainly belongs to one; then tell the user it went there instead of doing it here.",
    sendToChannelInput,
    run
  )
}
