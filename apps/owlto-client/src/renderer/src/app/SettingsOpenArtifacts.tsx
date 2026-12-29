import {
  normalizeOpenArtifactsServer,
  type OpenArtifactsAccount,
  type OpenArtifactsFailure,
  type OpenArtifactsMethod,
  openArtifactsKeySchema
} from '@owlto/sdk/shared/openartifacts'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { LoaderIcon } from '@renderer/components/ui/icons'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingRow } from './SettingRow'
import { useAppStore } from './store'

const METHODS: OpenArtifactsMethod[] = ['device', 'key']

/** The failures each sign-in method can end in, so each shows under its own method. */
const FAILURE_METHOD: Record<OpenArtifactsFailure, OpenArtifactsMethod | null> = {
  denied: 'device',
  expired: 'device',
  'no-sign-in': 'device',
  'invalid-key': 'key',
  network: null,
  'not-a-server': null,
  revoked: null
}

const hostOf = (server: string) => {
  try {
    return new URL(server).host
  } catch {
    return server
  }
}

function Failure({ failure }: { failure: OpenArtifactsFailure | null }) {
  const { t } = useTranslation()
  if (!failure) return null
  return (
    <p className="github-method-error" role="alert">
      {t(`openArtifacts.failure.${failure}`)}
    </p>
  )
}

function Connected({
  account
}: {
  account: Extract<OpenArtifactsAccount, { status: 'signed-in' }>
}) {
  const { t } = useTranslation()
  const signOut = useAppStore((s) => s.openArtifactsSignOut)
  return (
    <div className="github-connected">
      <i className="router-dot" aria-hidden />
      <span>{t('openArtifacts.connected', { server: hostOf(account.server) })}</span>
      <ActionButton size="sm" variant="outline" onAction={signOut}>
        {t('openArtifacts.signOut')}
      </ActionButton>
    </div>
  )
}

function DeviceCode({
  account
}: {
  account: Extract<OpenArtifactsAccount, { status: 'pending' }>
}) {
  const { t } = useTranslation()
  const cancel = useAppStore((s) => s.openArtifactsCancelSignIn)
  function openApproval() {
    // The code is on screen as well, so a blocked clipboard costs one more step, not the sign-in.
    void navigator.clipboard.writeText(account.userCode).catch(() => {})
    window.open(account.verificationUri, '_blank')
  }
  return (
    <>
      <p>{t('openArtifacts.pendingHelp', { server: hostOf(account.server) })}</p>
      <div className="github-device">
        <code>{account.userCode}</code>
        <LoaderIcon size={17} className="animate-spin" aria-label={t('openArtifacts.waiting')} />
        <Button size="sm" onClick={openApproval}>
          {t('openArtifacts.copyAndOpen')}
        </Button>
        <ActionButton size="sm" variant="ghost" onAction={cancel}>
          {t('openArtifacts.cancel')}
        </ActionButton>
      </div>
    </>
  )
}

/** Server address, then one of two ways to sign in there. */
function Connect({ failure }: { failure: OpenArtifactsFailure | null }) {
  const { t } = useTranslation()
  const signIn = useAppStore((s) => s.openArtifactsSignIn)
  const connectKey = useAppStore((s) => s.openArtifactsConnectKey)
  const [server, setServer] = useState('')
  const [method, setMethod] = useState<OpenArtifactsMethod>('device')
  const [key, setKey] = useState('')
  const [saving, setSaving] = useState(false)
  const normalized = normalizeOpenArtifactsServer(server)
  const validKey = openArtifactsKeySchema.safeParse(key)
  const failureMethod = failure ? FAILURE_METHOD[failure] : null
  async function saveKey() {
    if (!normalized || !validKey.success) return
    setSaving(true)
    await connectKey(normalized, validKey.data)
    setSaving(false)
    setKey('')
  }
  return (
    <>
      <SettingRow label={t('openArtifacts.server')} htmlFor="openartifacts-server">
        <input
          id="openartifacts-server"
          className="router-input"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder={t('openArtifacts.serverPlaceholder')}
          aria-invalid={server.trim() !== '' && !normalized}
          value={server}
          onChange={(event) => setServer(event.target.value)}
        />
      </SettingRow>
      {server.trim() !== '' && !normalized ? (
        <p className="github-method-error" role="alert">
          {t('openArtifacts.serverInvalid')}
        </p>
      ) : null}
      {failureMethod === null ? <Failure failure={failure} /> : null}
      <div className="github-methods" role="radiogroup" aria-label={t('openArtifacts.methods')}>
        {METHODS.map((option) => (
          <div className="github-method" key={option}>
            <label>
              <input
                type="radio"
                name="openartifacts-method"
                checked={method === option}
                onChange={() => setMethod(option)}
              />
              <span>{t(`openArtifacts.method.${option}`)}</span>
            </label>
            {method === option ? (
              <div className="github-method-body">
                <p>{t(`openArtifacts.method.${option}.help`)}</p>
                <div className="github-method-actions">
                  {option === 'device' ? (
                    <ActionButton
                      size="sm"
                      disabled={!normalized}
                      onAction={() => (normalized ? signIn(normalized) : Promise.resolve())}
                    >
                      {t('openArtifacts.signIn')}
                    </ActionButton>
                  ) : (
                    <>
                      <input
                        className="router-input"
                        type="password"
                        autoComplete="off"
                        aria-label={t('openArtifacts.keyLabel')}
                        placeholder={t('openArtifacts.keyLabel')}
                        value={key}
                        onChange={(event) => setKey(event.target.value)}
                      />
                      <Button
                        size="sm"
                        disabled={!normalized || !validKey.success}
                        pending={saving}
                        onClick={() => void saveKey()}
                      >
                        {t('openArtifacts.saveKey')}
                      </Button>
                    </>
                  )}
                </div>
                {failureMethod === option ? <Failure failure={failure} /> : null}
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </>
  )
}

export function OpenArtifactsSettings() {
  const { t } = useTranslation()
  const account = useAppStore((s) => s.openArtifacts)
  return (
    <>
      <p className="owlto-settings-tab-body">{t('openArtifacts.body')}</p>
      {account.status === 'signed-in' ? (
        <>
          <Connected account={account} />
          <Failure failure={account.failure} />
        </>
      ) : account.status === 'pending' ? (
        <DeviceCode account={account} />
      ) : (
        <Connect failure={account.failure} />
      )}
    </>
  )
}
