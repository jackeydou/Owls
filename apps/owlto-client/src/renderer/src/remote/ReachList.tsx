import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { LoaderIcon } from '@renderer/components/ui/icons'
import { Switch } from '@renderer/components/ui/switch'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  REMOTE_RELAY_PROVIDERS,
  type RemoteOverview,
  type RemoteRelayAccount
} from '../../../shared/remote'
import { failureMessage } from '../app/failures'
import { SettingRow } from '../app/SettingRow'
import { RelayStatusCard } from './RelayStatusCard'
import { useRemoteStore } from './store'

/**
 * The relay sign-in: a host signs in once, so the relay knows the Mac is the user's. Shows the
 * device code while signing in, and the account with its Macs after.
 */
function RelayAccountPanel({
  account,
  waiting
}: {
  account: RemoteRelayAccount
  /** The switch was turned on while signed out; the relay starts after the sign-in. */
  waiting: boolean
}) {
  const { t } = useTranslation()
  const signIn = useRemoteStore((s) => s.relaySignIn)
  const cancel = useRemoteStore((s) => s.relayCancelSignIn)
  const signOut = useRemoteStore((s) => s.relaySignOut)
  const macs = useRemoteStore((s) => s.relayMacs)
  const macsError = useRemoteStore((s) => s.relayMacsError)
  if (account.status === 'pending') {
    const openSignIn = () => {
      // The code is on screen as well, so a blocked clipboard costs one more step.
      void navigator.clipboard.writeText(account.userCode).catch(() => {})
      window.open(account.verificationUri, '_blank')
    }
    return (
      <div className="remote-relay-account">
        <p>{t('remote.account.pendingHelp')}</p>
        <div className="github-device">
          <code>{account.userCode}</code>
          <LoaderIcon size={17} className="animate-spin" aria-label={t('remote.account.waiting')} />
          <Button size="sm" onClick={openSignIn}>
            {t('remote.account.copyAndOpen')}
          </Button>
          <ActionButton size="sm" variant="ghost" onAction={cancel}>
            {t('remote.pairCancel')}
          </ActionButton>
        </div>
      </div>
    )
  }
  if (account.status === 'signed-out')
    return (
      <div className="remote-relay-account">
        <p>{t(waiting ? 'remote.account.signInToEnable' : 'remote.account.signedOutHelp')}</p>
        {account.failure ? (
          <p className="remote-error" role="alert">
            {t(`remote.account.failure.${account.failure}`)}
          </p>
        ) : null}
        <div className="remote-relay-providers">
          {REMOTE_RELAY_PROVIDERS.map((provider) => (
            <ActionButton key={provider} size="sm" onAction={() => signIn(provider)}>
              {t(`remote.account.signInWith.${provider}`)}
            </ActionButton>
          ))}
        </div>
      </div>
    )
  return (
    <div className="remote-relay-account">
      <div className="remote-relay-login">
        <span>
          {t('remote.account.signedInAs', {
            login: account.login,
            provider: t(`remote.account.provider.${account.provider}`)
          })}
          {macs ? ` · ${t('remote.account.macCount', { count: macs.length })}` : null}
        </span>
        <ActionButton size="sm" variant="ghost" onAction={signOut}>
          {t('remote.account.signOut')}
        </ActionButton>
      </div>
      {macsError ? (
        <p className="remote-error" role="alert">
          {failureMessage(macsError)}
        </p>
      ) : null}
    </div>
  )
}

/**
 * How other devices reach this Mac while remote access is on: the network, the relay with its
 * account, and keep-awake. Flat rows under the devices of "Others use this Mac".
 */
export function ReachList({ overview }: { overview: RemoteOverview }) {
  const { t } = useTranslation()
  const setRelay = useRemoteStore((s) => s.setRelay)
  const setKeepAwake = useRemoteStore((s) => s.setKeepAwake)
  const [switching, setSwitching] = useState(false)
  const { relay } = overview
  const relayOn = relay.enabled || relay.signInToEnable
  const run = (work: Promise<void>) => {
    setSwitching(true)
    void work.finally(() => setSwitching(false))
  }
  return (
    <div className="remote-reach">
      <h4>{t('remote.reachTitle')}</h4>
      <SettingRow
        label={t('remote.sameNetwork')}
        description={
          overview.addresses.length
            ? overview.addresses
                .filter((each) => each.recommended)
                .map((each) => each.host)
                .join(' · ') || overview.addresses[0]?.host
            : t('remote.noAddress')
        }
      />
      <SettingRow
        label={t('remote.relayAccess')}
        description={t('remote.relayAccessHelp')}
        htmlFor="remote-relay"
        detail={
          relayOn ? (
            <>
              <RelayStatusCard relay={relay} />
              <RelayAccountPanel account={relay.account} waiting={relay.signInToEnable} />
            </>
          ) : null
        }
      >
        <Switch
          id="remote-relay"
          checked={relayOn}
          disabled={switching}
          onCheckedChange={(checked) => run(setRelay(checked))}
        />
      </SettingRow>
      <SettingRow
        label={t('remote.keepAwake')}
        description={t('remote.keepAwakeHelp')}
        htmlFor="remote-keep-awake"
      >
        <Switch
          id="remote-keep-awake"
          checked={overview.keepAwake.enabled}
          disabled={switching}
          onCheckedChange={(checked) => run(setKeepAwake(checked))}
        />
      </SettingRow>
    </div>
  )
}
