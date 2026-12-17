import { z } from 'zod'
import type { DirectoryDevice } from '../remote/device-directory.js'
import { escapeBatch } from './render.js'
import { defineTool, type RouterTool } from './tools.js'

/**
 * The user's other Macs as the Router sees them: what lives on each, so a message about a
 * project or mini app that is not on this Mac does not turn into a worker that cannot find
 * it. `handoff` is true while cross-device collaboration is on; the Router then also gets
 * `suggest_device`, which puts a send-it-there button in the thread.
 */
export type RouterDevices = {
  devices(): DirectoryDevice[]
  /** Reads Macs whose list is stale, waiting at most a moment. */
  refresh(): Promise<void>
  handoff(): boolean
}

const ABOUT_LIMIT = 120
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()
const about = (text: string) => {
  const line = oneLine(text)
  return line.length > ABOUT_LIMIT ? `${line.slice(0, ABOUT_LIMIT)}…` : line
}

/** The other Macs block for the Router's context; null when there are none. */
export function renderDevices(devices: DirectoryDevice[], handoff: boolean): string | null {
  if (!devices.length) return null
  const lines = devices.map((device) => {
    const assistant = device.contents?.assistant
    const who =
      assistant && assistant.name !== device.name
        ? `${oneLine(assistant.name)} (on ${oneLine(device.name)})`
        : oneLine(device.name)
    const head = `- ${who} · ${device.deviceId} · ${device.online ? 'online' : 'offline'}`
    if (!device.contents) return `${head}: its projects and mini apps are not known yet`
    const projects = [...device.contents.projects]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => {
        const text = about(p.description)
        return text ? `${oneLine(p.name)} (${text})` : oneLine(p.name)
      })
    const apps = [...device.contents.miniapps].map(oneLine).sort((a, b) => a.localeCompare(b))
    return `${head}\n  Projects: ${projects.length ? projects.join('; ') : 'none'}\n  Mini apps: ${apps.length ? apps.join(', ') : 'none'}`
  })
  const rule = handoff
    ? 'When a message is about a project or mini app that is not on this Mac but is on one of these, do not dispatch a worker for it: workers run on this Mac and cannot reach the other one. Call suggest_device with that Mac, which shows the user a button that sends the message there, and tell the user in one line where it lives.'
    : 'When a message is about a project or mini app that is not on this Mac but is on one of these, do not dispatch a worker for it: workers run on this Mac and cannot reach the other one. Tell the user which Mac has it, so they can send the message there.'
  return escapeBatch(
    `The user's other Macs, each with its own assistant by name. Each runs its own Router, projects, mini apps, and workers; call another Mac by its assistant's name when you mention it to the user:\n${lines.join('\n')}\n${rule}`
  )
}

export const suggestDeviceInput = z
  .object({
    device: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .describe("The Mac, by the id, name, or assistant's name in the user's other Macs list."),
    reason: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .describe(
        'One short sentence for the user on why the message belongs there, such as "Owlto website is on MacB."'
      )
  })
  .strict()

export function suggestDeviceTool(
  run: (input: z.infer<typeof suggestDeviceInput>) => unknown
): RouterTool {
  return defineTool(
    'suggest_device',
    'Suggest device',
    'Show the user a button that sends their latest message in this thread to another of their Macs, as a new thread there, when the project or mini app it is about lives on that Mac and not on this one. Use it instead of dispatch_task for such a message. The user decides whether to send it; nothing is sent until they click.',
    suggestDeviceInput,
    run
  )
}
