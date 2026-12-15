import {
  MINIAPP_SYSTEM_CAPABILITIES,
  type MiniappCapability,
  type MiniappSharePreview
} from '@owlto/sdk/shared/miniapps'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import { IconButton } from '@renderer/components/ui/icon-button'
import { XIcon } from '@renderer/components/ui/icons'
import { type ReactNode, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingsGroup, SettingsLine } from './MiniappSettingsRows'
import './miniapp-settings.css'

/** The order capabilities are listed in, as in the app's settings. */
const ORDER: MiniappCapability[] = ['ai', ...MINIAPP_SYSTEM_CAPABILITIES]

/** Bytes as KB or MB, for the source size. */
function size(bytes: number, language: string): string {
  const format = (value: number, unit: string) =>
    `${value.toLocaleString(language, { maximumFractionDigits: 1 })} ${unit}`
  return bytes < 1024 * 1024 ? format(bytes / 1024, 'KB') : format(bytes / 1024 / 1024, 'MB')
}

/**
 * A shared app file that passed its checks, before it is installed: who signed it, what it
 * may ask for, and where it goes. Installing builds it on this Mac; nothing is allowed yet.
 */
export function MiniappImportDialog({
  preview,
  onClose
}: {
  preview: MiniappSharePreview
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const titleId = useId()
  const [problem, setProblem] = useState<{ message: string; log: string | null } | null>(null)
  const asks = ORDER.filter((capability) => preview.permissions.includes(capability))
  const authorName = preview.author.name ?? t('miniapps.share.authorUnknown')
  const update = preview.update
  const isNew = (item: string) =>
    update !== null &&
    ((update.addedPermissions as string[]).includes(item) || update.addedHosts.includes(item))
  const mark = (label: ReactNode, item: string) =>
    isNew(item) ? (
      <>
        {label} <Badge>{t('miniapps.share.newBadge')}</Badge>
      </>
    ) : (
      label
    )
  const asksHint = !update
    ? t('miniapps.share.asksHint')
    : update.addedPermissions.length + update.addedHosts.length > 0
      ? t('miniapps.share.newHint')
      : t('miniapps.share.updateKeepHint')

  const install = async () => {
    setProblem(null)
    const reply = await window.owlto.miniapps.importShare(preview.token)
    if (!reply.ok) {
      setProblem({ message: reply.error.message || t('miniapps.share.installFailed'), log: null })
      throw new Error(reply.error.message)
    }
    const result = reply.value
    if (result.kind === 'imported' || result.kind === 'updated') {
      // The app showing up in the list is the result.
      onClose()
      return 'quiet' as const
    }
    setProblem(
      result.kind === 'buildFailed'
        ? {
            message: update
              ? t('miniapps.share.updateBuildFailed')
              : t('miniapps.share.installBuildFailed'),
            log: result.build.log || null
          }
        : { message: t('miniapps.share.expired'), log: null }
    )
    throw new Error(result.kind)
  }

  return (
    <Dialog
      onClose={onClose}
      aria-labelledby={titleId}
      className="miniapp-settings miniapp-app-settings"
    >
      <header className="miniapp-settings-head">
        <h2 id={titleId}>
          {update
            ? t('miniapps.share.updateTitle', { name: update.name })
            : t('miniapps.share.installTitle', { name: preview.name })}
        </h2>
        <IconButton
          icon={<XIcon size={16} />}
          label={t('miniapps.settings.close')}
          onClick={onClose}
        />
      </header>
      <div className="miniapp-settings-body">
        {problem ? (
          <div className="miniapp-settings-problem" role="alert">
            <p>{problem.message}</p>
            {problem.log ? <pre className="miniapp-share-log">{problem.log}</pre> : null}
          </div>
        ) : null}
        <SettingsGroup title={t('miniapps.share.from')}>
          <SettingsLine label={t('miniapps.share.author')}>
            <span>
              {preview.mine ? t('miniapps.share.authorMine', { name: authorName }) : authorName}
            </span>
          </SettingsLine>
          <SettingsLine label={t('miniapps.share.key')}>
            <code>{preview.author.fingerprint}</code>
          </SettingsLine>
          {preview.mine ? null : <SettingsLine label={t('miniapps.share.keyHint')} tone="muted" />}
        </SettingsGroup>
        <SettingsGroup title={t('miniapps.share.asks')}>
          {asks.length === 0 && preview.hosts.length === 0 ? (
            <SettingsLine label={t('miniapps.share.asksNone')} tone="muted" />
          ) : (
            <>
              {asks.map((capability) => (
                <SettingsLine
                  key={capability}
                  label={mark(t(`miniapps.settings.capability.${capability}`), capability)}
                />
              ))}
              {preview.hosts.map((host) => (
                <SettingsLine
                  key={host}
                  label={mark(
                    <>
                      {t('miniapps.share.network')} <code>{host}</code>
                    </>,
                    host
                  )}
                />
              ))}
              <SettingsLine label={asksHint} tone="muted" />
            </>
          )}
        </SettingsGroup>
        <SettingsGroup title={t('miniapps.share.app')}>
          <SettingsLine label={t('miniapps.share.id')}>
            {update ? (
              <code>{update.appId}</code>
            ) : (
              <span>
                <code>{preview.appId}</code>
                {preview.appId === preview.sharedId
                  ? null
                  : ` ${t('miniapps.share.renamed', { shared: preview.sharedId })}`}
              </span>
            )}
          </SettingsLine>
          {update ? (
            <SettingsLine label={t('miniapps.share.changes')}>
              <span>{t('miniapps.share.changesValue', update.files)}</span>
            </SettingsLine>
          ) : null}
          <SettingsLine label={t('miniapps.share.size')}>
            <span>
              {t('miniapps.share.sizeValue', {
                count: preview.files,
                size: size(preview.bytes, i18n.language)
              })}
            </span>
          </SettingsLine>
          {update?.locallyModified ? (
            <SettingsLine label={t('miniapps.share.localChanges')} tone="problem" />
          ) : null}
        </SettingsGroup>
      </div>
      <footer className="miniapp-settings-foot">
        <Button variant="outline" size="sm" onClick={onClose}>
          {t('miniapps.share.cancel')}
        </Button>
        <ActionButton size="sm" onAction={install}>
          {update ? t('miniapps.share.update') : t('miniapps.share.install')}
        </ActionButton>
      </footer>
    </Dialog>
  )
}
