import { relayLabel } from '@owlto/sdk/shared/relay-server'
import type { RemoteOverview } from '@owlto/sdk/shared/remote'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { LoaderIcon } from '@renderer/components/ui/icons'
import { Switch } from '@renderer/components/ui/switch'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingRow } from '../app/SettingRow'
import { DeviceIconButton } from './DeviceRow'
import { DeviceIconDialog } from './device-icon'
import { useRemoteStore } from './store'

/**
 * The relay line of the This Mac card: who the relay knows this Mac as and whether it is
 * connected, the GitHub device code while signing in, or the way to sign in.
 */
function RelayLine({ overview }: { overview: RemoteOverview }) {
  const { t } = useTranslation()
  const setRelay = useRemoteStore((s) => s.setRelay)
  const signIn = useRemoteStore((s) => s.relaySignIn)
  const { relay } = overview
  const { account } = relay
  if (account.status === 'pending') {
    const openSignIn = () => {
      // The code is on screen as well, so a blocked clipboard costs one more step.
      void navigator.clipboard.writeText(account.userCode).catch(() => {})
      window.open(account.verificationUri, '_blank')
    }
    return (
      <div className="remote-mac-relay">
        <p>{t('remote.account.pendingHelp')}</p>
        <div className="github-device">
          <code>{account.userCode}</code>
          <LoaderIcon size={17} className="animate-spin" aria-label={t('remote.account.waiting')} />
          <Button size="sm" onClick={openSignIn}>
            {t('remote.account.copyAndOpen')}
          </Button>
          <ActionButton size="sm" variant="ghost" onAction={() => setRelay(false)}>
            {t('remote.pairCancel')}
          </ActionButton>
        </div>
      </div>
    )
  }
  if (account.status === 'signed-out' && relay.server.accounts)
    return (
      <div className="remote-mac-relay">
        <p>{t('remote.mac.signedOut')}</p>
        {account.failure ? (
          <p className="remote-error" role="alert">
            {t(`remote.account.failure.${account.failure}`)}
          </p>
        ) : null}
        <ActionButton
          size="sm"
          onAction={async () => {
            await setRelay(true)
            await signIn('github')
          }}
        >
          {t('remote.account.signInWith.github')}
        </ActionButton>
      </div>
    )
  const state = !relay.enabled
    ? 'off'
    : !overview.listening
      ? 'paused'
      : relay.state === 'online'
        ? 'online'
        : relay.state === 'offline'
          ? 'offline'
          : 'connecting'
  return (
    <div className="remote-mac-relay" data-state={state}>
      <p>
        <i
          className={`remote-status remote-status-${state === 'online' ? 'online' : 'offline'}`}
          aria-hidden
        />
        {account.status === 'signed-in'
          ? t(`remote.mac.relay.${state}`, { login: account.login })
          : t(`remote.mac.relayOpen.${state}`, { name: relayLabel(relay.server) })}
      </p>
      {relay.enabled ? null : (
        <ActionButton size="sm" variant="outline" onAction={() => setRelay(true)}>
          {t('remote.mac.relayOn')}
        </ActionButton>
      )}
    </div>
  )
}

/**
 * This Mac: its icon and name, the relay account it is on, whether the user's devices may use
 * it, and keep-awake. Signing out of the relay sits at the bottom, away from the switches.
 */
export function ThisMacCard({ overview }: { overview: RemoteOverview }) {
  const { t } = useTranslation()
  const setAccess = useRemoteStore((s) => s.setAccess)
  const setKeepAwake = useRemoteStore((s) => s.setKeepAwake)
  const signOut = useRemoteStore((s) => s.relaySignOut)
  const [editing, setEditing] = useState(false)
  const [switching, setSwitching] = useState(false)
  const target = { deviceId: overview.deviceId, key: overview.deviceId, kind: 'mac' } as const
  const run = (work: Promise<void>) => {
    setSwitching(true)
    void work.finally(() => setSwitching(false))
  }
  const signedIn = overview.relay.account.status === 'signed-in'
  return (
    <section className="remote-mac-card" aria-labelledby="remote-mac-title">
      <div className="remote-mac-head">
        <DeviceIconButton
          target={target}
          name={overview.deviceName}
          online={null}
          size="lg"
          onOpen={() => setEditing(true)}
        />
        <div className="remote-mac-title">
          <h3 id="remote-mac-title">{t('remote.thisMacNamed', { name: overview.deviceName })}</h3>
          <RelayLine overview={overview} />
        </div>
      </div>
      {overview.listenError ? (
        <p className="remote-error" role="alert">
          {overview.listenError}
        </p>
      ) : null}
      <SettingRow
        label={t('remote.mac.access')}
        description={t(overview.listening ? 'remote.mac.accessOn' : 'remote.mac.accessOff')}
        htmlFor="remote-access"
      >
        <Switch
          id="remote-access"
          checked={overview.listening}
          disabled={switching}
          onCheckedChange={(checked) => run(setAccess(checked))}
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
      {signedIn ? (
        <div className="remote-mac-foot">
          <ActionButton size="sm" variant="ghost" onAction={signOut}>
            {t('remote.mac.signOut')}
          </ActionButton>
        </div>
      ) : null}
      {editing ? (
        <DeviceIconDialog
          target={target}
          name={overview.deviceName}
          onClose={() => setEditing(false)}
        />
      ) : null}
    </section>
  )
}
