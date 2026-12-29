import type { AppSettings, Reply } from '@owlto/sdk/shared/app'
import { UIError, uiFailure } from './failures'
import { useAppStore } from './store'

/** Runs a Skills & MCP call and keeps the saved settings; a failure throws for the caller to show. */
export async function saveToolkit(
  call: () => Promise<Reply<AppSettings | null>>
): Promise<boolean> {
  const reply = await call()
  if (!reply.ok) throw new UIError(reply.error)
  if (reply.value) useAppStore.setState({ settings: reply.value })
  return reply.value !== null
}

/** The same, for a click without a place of its own to show the failure: it becomes the error toast. */
export async function saveToolkitQuietly(
  call: () => Promise<Reply<AppSettings | null>>
): Promise<boolean> {
  try {
    return await saveToolkit(call)
  } catch (error) {
    useAppStore.setState({ error: uiFailure(error) })
    return false
  }
}
