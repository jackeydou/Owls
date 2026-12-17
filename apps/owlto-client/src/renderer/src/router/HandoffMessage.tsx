import { pickedAgents } from '@owlto/sdk/shared/agents'
import type { SessionItem } from '@owlto/sdk/shared/app'
import { ActionButton } from '@renderer/components/ui/action-button'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { UIError } from '../app/failures'
import { useAppStore } from '../app/store'
import { AssistantAvatar, useAssistant } from '../remote/assistant'
import { backendFor } from '../remote/backend'
import { useRemoteStore } from '../remote/store'

/**
 * The Router found that a message belongs on another of the user's Macs: says why, with a
 * button that sends the message there as a new thread. The thread runs and stays on that
 * Mac; only a hand-off to this Mac opens it here.
 */
export function HandoffMessage({
  item,
  source
}: {
  item: SessionItem
  /** The user message to send; undefined while the thread's items are still loading. */
  source: SessionItem | undefined
}) {
  const { t } = useTranslation()
  const handoff = item.handoff
  // The device as this window knows it: this Mac (owner null), a Mac it drives, or neither.
  const status = useRemoteStore((s) => {
    const overview = s.overview
    if (!overview || !handoff) return 'unknown'
    if (handoff.deviceId === overview.deviceId) return 'local'
    const device = overview.devices.find((d) => d.deviceId === handoff.deviceId)
    return device ? (device.status === 'online' ? 'online' : 'offline') : 'unknown'
  })
  // The card names the device's assistant; items saved before assistants carry the device name.
  const assistant = useAssistant(handoff?.deviceId ?? null)
  const [sent, setSent] = useState(false)
  const name = status === 'unknown' ? (handoff?.name ?? '') : assistant.name
  const target =
    status === 'unknown' || !handoff
      ? undefined
      : { owner: status === 'local' ? null : handoff.deviceId, online: status !== 'offline' }
  if (!handoff) return null
  const send = async () => {
    if (!target || !source) return 'quiet' as const
    const api = backendFor(target.owner)
    const created = await api.createThread({ projectId: null })
    if (!created.ok) throw new UIError(created.error)
    const sent = await api.sendRouter({
      routerId: created.value.id,
      commandId: crypto.randomUUID(),
      text: source.text,
      agents: pickedAgents(source)
    })
    if (!sent.ok) throw new UIError(sent.error)
    if (target.owner === null) useAppStore.getState().showThread(created.value.id)
    else setSent(true)
    return 'done' as const
  }
  const ready = Boolean(target?.online && source?.text.trim())
  return (
    <blockquote className="router-forwarded router-peer">
      <span className="router-peer-head">
        {status === 'unknown' ? null : <AssistantAvatar assistant={assistant} size={16} />}
        {t('handoff.title', { name })}
        {target && !target.online ? (
          <span className="router-peer-status">· {t('handoff.offline')}</span>
        ) : null}
      </span>
      <p>{item.text}</p>
      {source?.attachments?.length ? <p>{t('handoff.attachments')}</p> : null}
      {sent ? (
        <p>{t('handoff.handedOff', { name })}</p>
      ) : target ? (
        <div className="router-peer-actions">
          <ActionButton
            size="sm"
            variant="default"
            disabled={!ready}
            doneLabel={t('handoff.sent')}
            onAction={send}
          >
            {t('handoff.send', { name })}
          </ActionButton>
        </div>
      ) : (
        <p>{t('handoff.unknown', { name })}</p>
      )}
    </blockquote>
  )
}
