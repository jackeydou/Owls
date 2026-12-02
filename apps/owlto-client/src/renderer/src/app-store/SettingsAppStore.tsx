import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import { IconButton } from '@renderer/components/ui/icon-button'
import {
  AlertCircleIcon,
  CheckIcon,
  ExternalLinkIcon,
  KeyIcon,
  PlusIcon,
  TrashIcon,
  UploadIcon
} from '@renderer/components/ui/icons'
import { Select } from '@renderer/components/ui/select'
import { Switch } from '@renderer/components/ui/switch'
import { type DragEvent, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Failure, Project } from '../../../shared/app'
import {
  ASC_KEYS_URL,
  type AscAccount,
  type AscApp,
  ascAddAccountSchema,
  ascVendorNumberSchema
} from '../../../shared/app-store'
import { failureMessage } from '../app/failures'
import { SettingRow } from '../app/SettingRow'
import { useAppStore } from '../app/store'
import { appStoreActions, appStoreFailure, useAppStoreStore } from './store'
import './app-store.css'
import './reports.css'

/** Loads the accounts once for whatever page needs them. */
export function useAscAccounts(): AscAccount[] | null {
  const accounts = useAppStoreStore((s) => s.accounts)
  useEffect(() => {
    if (accounts === null) void appStoreActions.loadAccounts()
  }, [accounts])
  return accounts
}

/** The vendor number sales reports need, shown on the account and edited in place. */
function VendorNumber({ account }: { account: AscAccount }) {
  const { t } = useTranslation()
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  if (draft === null)
    return (
      <span className="asc-vendor">
        {account.vendorNumber
          ? t('appStore.vendor.value', { number: account.vendorNumber })
          : t('appStore.vendor.none')}
        <Button
          size="custom"
          variant="link"
          className="asc-vendor-edit"
          onClick={() => setDraft(account.vendorNumber ?? '')}
        >
          {t(account.vendorNumber ? 'appStore.vendor.edit' : 'appStore.vendor.add')}
        </Button>
      </span>
    )
  const valid = ascVendorNumberSchema.safeParse(draft).success
  async function save() {
    setFailure(null)
    try {
      await appStoreActions.setVendorNumber({ accountId: account.id, vendorNumber: draft ?? '' })
    } catch (error) {
      setFailure(appStoreFailure(error))
      throw error
    }
    setDraft(null)
  }
  return (
    <span className="asc-vendor-form">
      <label htmlFor={id} className="sr-only">
        {t('appStore.vendor.label')}
      </label>
      <input
        id={id}
        className="router-input asc-mono"
        value={draft}
        inputMode="numeric"
        maxLength={12}
        placeholder={t('appStore.vendor.placeholder')}
        onChange={(event) => setDraft(event.target.value)}
      />
      <Button size="sm" variant="outline" onClick={() => setDraft(null)}>
        {t('appStore.cancel')}
      </Button>
      <ActionButton size="sm" disabled={!valid} onAction={save}>
        {t('appStore.vendor.save')}
      </ActionButton>
      <small>{t('appStore.vendor.help')}</small>
      {failure ? (
        <p className="asc-error" role="alert">
          {failureMessage(failure)}
        </p>
      ) : null}
    </span>
  )
}

function AccountRow({ account }: { account: AscAccount }) {
  const { t } = useTranslation()
  const [confirming, setConfirming] = useState(false)
  const label = t('appStore.removeAccount')
  return (
    <li className="asc-account">
      <span className="asc-account-icon">
        <KeyIcon size={16} />
      </span>
      <div className="asc-account-text">
        <strong>{account.name}</strong>
        <span>{t('appStore.accountMeta', { keyId: account.keyId, count: account.appCount })}</span>
        <VendorNumber account={account} />
      </div>
      <span className="asc-ok">
        <CheckIcon size={14} />
        {t('appStore.keyStored')}
      </span>
      <IconButton
        size="sm"
        label={label}
        tooltip={label}
        icon={<TrashIcon size={16} />}
        onClick={() => setConfirming(true)}
      />
      {confirming ? (
        <Dialog
          className="asc-dialog"
          aria-labelledby={`asc-remove-${account.id}`}
          onClose={() => setConfirming(false)}
        >
          <h2 id={`asc-remove-${account.id}`}>
            {t('appStore.removeTitle', { name: account.name })}
          </h2>
          <p>{t('appStore.removeBody')}</p>
          <footer>
            <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
              {t('appStore.cancel')}
            </Button>
            <ActionButton
              size="sm"
              variant="destructive"
              onAction={() => appStoreActions.removeAccount(account.id)}
            >
              {t('appStore.remove')}
            </ActionButton>
          </footer>
        </Dialog>
      ) : null}
    </li>
  )
}

/** Reads a dropped or picked .p8 file; the Key ID is in Apple's file name. */
async function readKeyFile(file: File): Promise<{ name: string; text: string; keyId: string }> {
  const keyId = /AuthKey_([A-Z0-9]{10})\.p8$/.exec(file.name)?.[1] ?? ''
  return { name: file.name, text: await file.text(), keyId }
}

function AddAccountForm({ onClose }: { onClose: (() => void) | null }) {
  const { t } = useTranslation()
  const nameId = useId()
  const issuerId = useId()
  const keyIdId = useId()
  const fileInput = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [issuer, setIssuer] = useState('')
  const [keyId, setKeyId] = useState('')
  const [key, setKey] = useState<{ name: string; text: string } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const input = {
    name,
    issuerId: issuer,
    keyId: keyId.trim().toUpperCase(),
    privateKey: key?.text ?? ''
  }
  const valid = ascAddAccountSchema.safeParse(input).success

  async function takeFile(file: File | undefined) {
    if (!file) return
    const read = await readKeyFile(file)
    setKey({ name: read.name, text: read.text })
    if (read.keyId && !keyId) setKeyId(read.keyId)
    setFailure(null)
  }
  function drop(event: DragEvent) {
    event.preventDefault()
    setDragging(false)
    void takeFile(event.dataTransfer.files[0])
  }
  async function save() {
    setFailure(null)
    try {
      await appStoreActions.addAccount(input)
    } catch (error) {
      setFailure(appStoreFailure(error))
      throw error
    }
    setName('')
    setIssuer('')
    setKeyId('')
    setKey(null)
    onClose?.()
    return 'done' as const
  }
  return (
    <form
      className="asc-add"
      onSubmit={(event) => {
        event.preventDefault()
      }}
    >
      <h3>{t('appStore.addAccount')}</h3>
      <div className="asc-add-grid">
        <label htmlFor={issuerId}>
          <span>{t('appStore.issuerId')}</span>
          <input
            id={issuerId}
            className="router-input asc-mono"
            value={issuer}
            spellCheck={false}
            placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
            onChange={(event) => setIssuer(event.target.value)}
          />
        </label>
        <label htmlFor={keyIdId}>
          <span>{t('appStore.keyId')}</span>
          <input
            id={keyIdId}
            className="router-input asc-mono"
            value={keyId}
            spellCheck={false}
            maxLength={10}
            placeholder="XXXXXXXXXX"
            onChange={(event) => setKeyId(event.target.value)}
          />
        </label>
        <label htmlFor={nameId}>
          <span>{t('appStore.name')}</span>
          <input
            id={nameId}
            className="router-input"
            value={name}
            maxLength={60}
            placeholder={t('appStore.namePlaceholder')}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
      </div>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a drop target only; the Choose file button is the keyboard and pointer path. */}
      <div
        className="asc-drop"
        data-dragging={dragging || undefined}
        data-chosen={key ? true : undefined}
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={drop}
      >
        {key ? <CheckIcon size={16} /> : <UploadIcon size={16} />}
        {key ? (
          <span>{t('appStore.keyChosen', { file: key.name })}</span>
        ) : (
          <span>{t('appStore.dropKey')}</span>
        )}
        <Button type="button" size="sm" variant="ghost" onClick={() => fileInput.current?.click()}>
          {t('appStore.chooseFile')}
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept=".p8"
          hidden
          aria-label={t('appStore.keyFile')}
          onChange={(event) => {
            void takeFile(event.target.files?.[0])
            event.target.value = ''
          }}
        />
      </div>
      {failure ? (
        <p className="asc-error" role="alert">
          <AlertCircleIcon size={15} />
          {failureMessage(failure)}
          {failure.code === 'asc_request_failed' && failure.message ? ` (${failure.message})` : ''}
        </p>
      ) : null}
      <footer>
        <p className="asc-help">
          {t('appStore.keyHelp')}{' '}
          <a href={ASC_KEYS_URL} target="_blank" rel="noreferrer">
            {t('appStore.openKeys')}
            <ExternalLinkIcon size={12} />
          </a>
        </p>
        {onClose ? (
          <Button type="button" size="sm" variant="outline" onClick={onClose}>
            {t('appStore.cancel')}
          </Button>
        ) : null}
        <ActionButton size="sm" disabled={!valid} onAction={save} doneLabel={t('appStore.saved')}>
          {t('appStore.testAndSave')}
        </ActionButton>
      </footer>
    </form>
  )
}

/** Settings → App Store Connect: the Apple accounts added on this Mac. */
export function AppStoreSettingsPane() {
  const { t } = useTranslation()
  const accounts = useAscAccounts()
  const [adding, setAdding] = useState(false)
  const empty = accounts !== null && accounts.length === 0
  return (
    <section className="owlto-settings-section asc-settings">
      <h2>{t('appStore.title')}</h2>
      <p>{t('appStore.help')}</p>
      {accounts?.length ? (
        <ul className="asc-accounts" aria-label={t('appStore.accounts')}>
          {accounts.map((account) => (
            <AccountRow key={account.id} account={account} />
          ))}
        </ul>
      ) : null}
      {empty || adding ? (
        <AddAccountForm onClose={empty ? null : () => setAdding(false)} />
      ) : accounts ? (
        <Button
          className="asc-add-button"
          size="sm"
          variant="outline"
          onClick={() => setAdding(true)}
        >
          <PlusIcon size={15} />
          {t('appStore.addAccount')}
        </Button>
      ) : null}
    </section>
  )
}

/** Project settings → App Store Connect: which account and app the project uses. */
export function ProjectAppStorePage({
  project,
  save
}: {
  project: Project
  save: (appStore: Project['settings']['appStore']) => Promise<unknown>
}) {
  const { t } = useTranslation()
  const accounts = useAscAccounts()
  const showSettings = useAppStore((s) => s.showSettings)
  const link = project.settings.appStore
  const [accountId, setAccountId] = useState(link?.accountId ?? '')
  const [apps, setApps] = useState<AscApp[] | null>(null)
  const [appsFailure, setAppsFailure] = useState<Failure | null>(null)
  const accountLabel = useId()
  const appLabel = useId()
  const account = accounts?.find((item) => item.id === accountId) ?? null
  const missing = Boolean(link && accounts && !accounts.some((item) => item.id === link.accountId))

  useEffect(() => {
    if (!account) {
      setApps(null)
      return
    }
    let live = true
    setApps(null)
    setAppsFailure(null)
    appStoreActions
      .apps(account.id)
      .then((list) => {
        if (live) setApps(list)
      })
      .catch((error: unknown) => {
        if (live) setAppsFailure(appStoreFailure(error))
      })
    return () => {
      live = false
    }
  }, [account])

  function pickApp(appId: string) {
    const app = apps?.find((item) => item.id === appId)
    if (!app || !account) return
    void save({
      enabled: true,
      accountId: account.id,
      appId: app.id,
      appName: app.name,
      bundleId: app.bundleId,
      notify: link?.notify ?? true
    })
  }
  const selectedApp = link && link.accountId === accountId ? link.appId : ''
  return (
    <section className="owlto-settings-section asc-settings">
      <h2>{t('projectSettings.page.appStore')}</h2>
      <p>{t('appStore.project.help', { project: project.name })}</p>
      <SettingRow
        label={t('appStore.project.enabled')}
        description={link ? undefined : t('appStore.project.enabledHelp')}
      >
        <Switch
          checked={Boolean(link?.enabled)}
          disabled={!link}
          aria-label={t('appStore.project.enabled')}
          onCheckedChange={(enabled) => {
            if (link) void save({ ...link, enabled })
          }}
        />
      </SettingRow>
      <SettingRow
        label={t('appStore.project.account')}
        labelId={accountLabel}
        description={t('appStore.project.accountHelp')}
      >
        {accounts && accounts.length === 0 && !missing ? (
          <Button size="sm" variant="outline" onClick={() => showSettings('appStore')}>
            <PlusIcon size={15} />
            {t('appStore.project.noAccounts')}
          </Button>
        ) : (
          <Select
            aria-labelledby={accountLabel}
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
          >
            <option value="" disabled>
              {t('appStore.project.pickAccount')}
            </option>
            {accounts?.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        )}
      </SettingRow>
      <SettingRow
        label={t('appStore.project.app')}
        labelId={appLabel}
        description={t('appStore.project.appHelp')}
        detail={
          appsFailure ? (
            <p className="asc-error" role="alert">
              <AlertCircleIcon size={15} />
              {failureMessage(appsFailure)}
            </p>
          ) : null
        }
      >
        <Select
          aria-labelledby={appLabel}
          value={selectedApp}
          disabled={!apps}
          onChange={(event) => pickApp(event.target.value)}
        >
          <option value="" disabled>
            {account && !apps && !appsFailure
              ? t('appStore.project.loadingApps')
              : t('appStore.project.pickApp')}
          </option>
          {apps?.map((app) => (
            <option key={app.id} value={app.id}>
              {app.name} · {app.bundleId}
            </option>
          ))}
        </Select>
      </SettingRow>
      <SettingRow
        label={t('appStore.project.notify')}
        description={t('appStore.project.notifyHelp')}
      >
        <Switch
          checked={Boolean(link?.notify)}
          disabled={!link}
          aria-label={t('appStore.project.notify')}
          onCheckedChange={(notify) => {
            if (link) void save({ ...link, notify })
          }}
        />
      </SettingRow>
      {missing ? (
        <div className="asc-callout" role="status">
          <AlertCircleIcon size={16} />
          <p>{t('appStore.project.missing')}</p>
          <Button size="sm" variant="outline" onClick={() => showSettings('appStore')}>
            {t('appStore.project.addHere')}
          </Button>
        </div>
      ) : null}
    </section>
  )
}
