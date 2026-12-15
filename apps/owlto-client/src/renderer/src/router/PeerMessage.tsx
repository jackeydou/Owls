import type { SessionItem } from '@owlto/sdk/shared/app'
import { ActionButton } from '@renderer/components/ui/action-button'
import { LaptopIcon } from '@renderer/components/ui/icons'
import { useTranslation } from 'react-i18next'
import { UIError } from '../app/failures'
import { backend } from '../remote/backend'

/**
 * Cross-device collaboration in a thread: a message, ask, or reply between this Mac's
 * Router and another Mac's. An ask that waits for the user carries Allow and Decline.
 */
export function PeerMessage({ item }: { item: SessionItem }) {
  const { t } = useTranslation()
  const peer = item.peer
  if (!peer) return null
  const label =
    peer.kind === 'reply'
      ? t('peer.replyFrom', { name: peer.name })
      : peer.kind === 'ask'
        ? peer.direction === 'in'
          ? t('peer.askFrom', { name: peer.name })
          : t('peer.askTo', { name: peer.name })
        : peer.direction === 'in'
          ? t('peer.messageFrom', { name: peer.name })
          : t('peer.messageTo', { name: peer.name })
  const status = peer.status && peer.kind !== 'message' ? statusLabel(t, peer.status) : null
  return (
    <blockquote className="router-forwarded router-peer">
      <span className="router-peer-head">
        <LaptopIcon size={14} aria-hidden />
        {label}
        {status ? <span className="router-peer-status">· {status}</span> : null}
      </span>
      <p>{item.text}</p>
      {peer.kind === 'ask' &&
      peer.direction === 'in' &&
      peer.status === 'approval' &&
      peer.askId ? (
        <AskApproval askId={peer.askId} />
      ) : null}
    </blockquote>
  )
}

function AskApproval({ askId }: { askId: string }) {
  const { t } = useTranslation()
  const resolve = async (allow: boolean) => {
    const reply = await backend().resolvePeerAsk({ askId, allow })
    if (!reply.ok) throw new UIError(reply.error)
    return 'quiet' as const
  }
  return (
    <div className="router-peer-actions">
      <ActionButton size="sm" variant="default" onAction={() => resolve(true)}>
        {t('peer.allow')}
      </ActionButton>
      <ActionButton size="sm" variant="ghost" onAction={() => resolve(false)}>
        {t('peer.decline')}
      </ActionButton>
    </div>
  )
}

function statusLabel(t: (key: string) => string, status: string): string {
  switch (status) {
    case 'sent':
      return t('peer.status.sent')
    case 'delivered':
      return t('peer.status.delivered')
    case 'approval':
      return t('peer.status.approval')
    case 'running':
    case 'progress':
      return t('peer.status.running')
    case 'done':
      return t('peer.status.done')
    case 'declined':
      return t('peer.status.declined')
    case 'failed':
      return t('peer.status.failed')
    case 'cancelled':
      return t('peer.status.cancelled')
    default:
      return status
  }
}
