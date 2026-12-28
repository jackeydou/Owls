import type { Failure } from '@owlto/sdk/shared/app'
import { normalizeRelayUrl, relayLabel } from '@owlto/sdk/shared/relay-server'
import type { RemoteOverview } from '@owlto/sdk/shared/remote'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { type FormEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { failureMessage } from '../app/failures'
import { SettingRow } from '../app/SettingRow'
import { devicesToPairAgain } from './devices'
import { RelaySwitchDialog } from './RelaySwitchDialog'
import { useRemoteStore } from './store'

/** How to deploy the relay on one's own Cloudflare account. */
const SELF_HOSTING_URL =
  'https://github.com/jackeydou/Owls/blob/main/packages/owlto-relay/SELF_HOSTING.md'

/**
 * Which relay this Mac goes through: the Owlto relay, or one the user deployed on their own
 * Cloudflare account. Changing it checks the address first; the form stays open on a failure.
 * With an iPhone paired, it first asks, since the iPhone does not follow to the new relay.
 */
export function RelayServerRow({ overview }: { overview: RemoteOverview }) {
  const { t } = useTranslation()
  const setRelayServer = useRemoteStore((s) => s.setRelayServer)
  const { server } = overview.relay
  const pairAgain = devicesToPairAgain(overview)
  const [editing, setEditing] = useState(false)
  const [address, setAddress] = useState('')
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  /** The switch waiting for a yes: an address, or null for the Owlto relay. */
  const [confirming, setConfirming] = useState<{ url: string | null } | null>(null)
  const host = (() => {
    try {
      return new URL(server.url).host
    } catch {
      return server.url
    }
  })()
  const current = server.custom
    ? server.name
      ? t('remote.relayServer.customNamed', { name: server.name, host })
      : host
    : t('remote.relayServer.owlto')
  const close = () => {
    setEditing(false)
    setAddress('')
    setFailure(null)
  }
  const change = async (url: string | null) => {
    setFailure(null)
    const result = await setRelayServer(url)
    if (result) setFailure(result)
    else close()
    return result
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    // A mistyped address or the relay in use moves nothing, so there is nothing to ask.
    const next = normalizeRelayUrl(address)
    if (pairAgain.length && next && next !== server.url) {
      setConfirming({ url: address })
      return
    }
    setPending(true)
    await change(address)
    setPending(false)
  }
  const row = (
    <SettingRow
      label={t('remote.relayServer.label')}
      description={current}
      detail={
        editing ? (
          <form className="remote-relay-server-form" onSubmit={(event) => void submit(event)}>
            <div className="remote-lan-fields">
              <input
                className="router-input"
                aria-label={t('remote.relayServer.addressLabel')}
                placeholder="owlto-relay.example.workers.dev"
                autoComplete="off"
                spellCheck={false}
                // biome-ignore lint/a11y/noAutofocus: the field is the only thing the user opened the form for.
                autoFocus
                value={address}
                onChange={(event) => {
                  setAddress(event.target.value)
                  setFailure(null)
                }}
              />
              <Button type="submit" size="sm" disabled={!address.trim()} pending={pending}>
                {t('remote.relayServer.use')}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={close}>
                {t('remote.pairCancel')}
              </Button>
            </div>
            {failure ? (
              <p className="remote-error" role="alert">
                {failureMessage(failure)}
              </p>
            ) : null}
            <p className="remote-detail-help">
              {t('remote.relayServer.switchHelp')}{' '}
              <a href={SELF_HOSTING_URL} target="_blank" rel="noreferrer">
                {t('remote.relayServer.deployLink')}
              </a>
            </p>
          </form>
        ) : failure ? (
          <p className="remote-error" role="alert">
            {failureMessage(failure)}
          </p>
        ) : server.custom && !server.push ? (
          <p className="remote-detail-help">
            {t('remote.relayServer.noPush', { name: relayLabel(server) })}
          </p>
        ) : null
      }
    >
      {editing ? null : (
        <div className="remote-relay-server-actions">
          {!server.custom ? null : pairAgain.length ? (
            <Button size="sm" variant="ghost" onClick={() => setConfirming({ url: null })}>
              {t('remote.relayServer.useOwlto')}
            </Button>
          ) : (
            <ActionButton
              size="sm"
              variant="ghost"
              onAction={async () => ((await change(null)) ? 'quiet' : 'done')}
            >
              {t('remote.relayServer.useOwlto')}
            </ActionButton>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setFailure(null)
              setEditing(true)
            }}
          >
            {t('remote.relayServer.change')}
          </Button>
        </div>
      )}
    </SettingRow>
  )
  return (
    <>
      {row}
      {confirming ? (
        <RelaySwitchDialog
          devices={pairAgain}
          onSwitch={async () => {
            await change(confirming.url)
          }}
          onClose={() => setConfirming(null)}
        />
      ) : null}
    </>
  )
}
