import type { SendKey } from '@owlto/sdk/shared/app'

/** Whether `event` is the send key the user picked; Shift or Option with it starts a new line. */
export function isSendKeyEvent(sendKey: SendKey, event: KeyboardEvent): boolean {
  if (event.key !== 'Enter' || event.shiftKey || event.altKey) return false
  const mod = event.metaKey || event.ctrlKey
  return sendKey === 'mod-enter' ? mod : !mod
}
