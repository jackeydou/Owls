import type { RemoteRelayState } from '@owlto/sdk/shared/remote'
import { ActionButton } from '@renderer/components/ui/action-button'
import { useTranslation } from 'react-i18next'
import { useRemoteStore } from './store'

/** Relay answers with their own explanation; anything else shows the generic line and its code. */
const KNOWN_ERRORS = new Set([
  'relay_login',
  'relay_quota',
  'relay_replaced',
  'relay_denied',
  'relay_version',
  'relay_unreachable',
  'relay_timeout',
  'relay_closed',
  'relay_silent',
  'relay_socket',
  'relay_limited'
])

/** A time today shows as the time alone; an older one with its date. */
function shortTime(at: number): string {
  const date = new Date(at)
  const today = new Date().toDateString() === date.toDateString()
  return today
    ? date.toLocaleTimeString(undefined, { timeStyle: 'short' })
    : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

type Shown = 'online' | 'connecting' | 'offline' | 'error'

/**
 * The relay connection under the relay switch: connected and since when, connecting, or why
 * it is not connected, when it last was, and whether Owlto tries again on its own. Answers
 * that stop automatic retries get a Reconnect button; an ended sign-in is fixed by the
 * sign-in below instead.
 */
export function RelayStatusCard({ relay }: { relay: RemoteRelayState }) {
  const { t } = useTranslation()
  const retry = useRemoteStore((s) => s.relayRetry)
  // `off` with the switch on means the relay could not start at all (`relayError`).
  if (relay.state === 'off' && !(relay.enabled && relay.error)) return null
  const state = relay.state === 'off' ? 'offline' : relay.state
  const error = state === 'online' ? null : relay.error
  const shown: Shown = state === 'offline' && error ? 'error' : state
  const login = error === 'relay_login'
  const reason = error
    ? KNOWN_ERRORS.has(error)
      ? t(`remote.relayError.${error}`)
      : t('remote.relayError.other', { code: error })
    : null
  const meta: string[] = []
  if (state === 'online' && relay.since)
    meta.push(t('remote.relayCard.since', { time: shortTime(relay.since) }))
  if (state !== 'online' && relay.since)
    meta.push(t('remote.relayCard.lastConnected', { time: shortTime(relay.since) }))
  if (state === 'offline') {
    if (relay.retryAt) meta.push(t('remote.relayCard.retryAt', { time: shortTime(relay.retryAt) }))
    else if (!login) meta.push(t('remote.relayCard.noRetry'))
  }
  return (
    <div className={`remote-relay-card remote-relay-card-${shown}`} role="status">
      <i className={`remote-status remote-status-${shown}`} aria-hidden />
      <div className="remote-relay-card-body">
        <strong>{t(`remote.relayCard.state.${state}`)}</strong>
        {reason ? <p>{reason}</p> : null}
        {meta.length ? <small>{meta.join(' · ')}</small> : null}
      </div>
      {state === 'offline' && !login ? (
        <ActionButton size="sm" onAction={retry}>
          {t('remote.relayCard.retry')}
        </ActionButton>
      ) : null}
    </div>
  )
}
