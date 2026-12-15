import type { Failure } from '@owlto/sdk/shared/app'
import {
  ASC_LOCALIZED_FIELDS,
  ASC_TEXT_LIMITS,
  type AscLocalizedField,
  type AscOverview,
  type AscSaveVersion,
  type AscVersion,
  type AscVersionDetail,
  ascVersionEditable
} from '@owlto/sdk/shared/app-store'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import { IconButton } from '@renderer/components/ui/icon-button'
import { LoaderIcon, XIcon } from '@renderer/components/ui/icons'
import { Select } from '@renderer/components/ui/select'
import { Switch } from '@renderer/components/ui/switch'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ErrorLine, Status, versionTone } from './parts'
import { appStoreActions, appStoreFailure } from './store'
import { VersionScreenshots } from './VersionScreenshots'

type TextEdits = Record<string, Partial<Record<AscLocalizedField, string>>>
type VersionEdits = {
  buildId?: string
  releaseType?: 'manual' | 'after_approval'
  phased?: boolean
  copyright?: string
}

/** Fields shown as a multi-line box, with their height in rows. */
const MULTILINE: Partial<Record<AscLocalizedField, number>> = {
  description: 8,
  whatsNew: 4,
  promotionalText: 2
}
/** Apple lets promotional text change at any time, even on a live version. */
const ALWAYS_EDITABLE: AscLocalizedField[] = ['promotionalText']
const FIELD_ORDER: AscLocalizedField[] = [
  'promotionalText',
  'description',
  'whatsNew',
  'keywords',
  'supportUrl',
  'marketingUrl'
]

/** Builds that can be chosen for a version: processed and not expired. */
function buildOptions(overview: AscOverview, version: AscVersion) {
  const options = overview.builds
    .filter((build) => build.processing === 'valid' && build.internal !== 'expired')
    .map((build) => ({ id: build.id, label: `${build.version} (${build.buildNumber})` }))
  if (version.build && !options.some((option) => option.id === version.build?.id))
    options.unshift({ id: version.build.id, label: version.build.buildNumber })
  return options
}

/**
 * The wide editor for one App Store version: its build, how it releases, and its text and
 * screenshots in each language. Opens over the app, since the sidebar is too narrow for it.
 */
export function VersionEditor({
  overview,
  versionId,
  fallback,
  onClose,
  onNotice
}: {
  overview: AscOverview
  versionId: string
  /** The panel's copy of the version, shown while the full one loads. */
  fallback: AscVersion | null
  onClose: () => void
  onNotice: (text: string) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const projectId = overview.projectId
  const [detail, setDetail] = useState<AscVersionDetail | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [localeId, setLocaleId] = useState<string | null>(null)
  const [texts, setTexts] = useState<TextEdits>({})
  const [edits, setEdits] = useState<VersionEdits>({})
  const [discarding, setDiscarding] = useState(false)

  useEffect(() => {
    let live = true
    appStoreActions.version({ projectId, versionId }).then(
      (value) => {
        if (live) setDetail(value)
      },
      (error) => {
        if (live) setFailure(appStoreFailure(error))
      }
    )
    return () => {
      live = false
    }
  }, [projectId, versionId])

  const version = detail?.version ?? fallback
  const editable = version ? ascVersionEditable(version.state) : false
  const localization =
    detail?.localizations.find((item) => item.id === localeId) ?? detail?.localizations[0] ?? null

  const changedTexts = (detail?.localizations ?? []).flatMap((item) => {
    const fields = Object.fromEntries(
      ASC_LOCALIZED_FIELDS.flatMap((field) => {
        const value = texts[item.id]?.[field]
        return value !== undefined && value !== item[field] ? [[field, value]] : []
      })
    )
    return Object.keys(fields).length ? [{ id: item.id, ...fields }] : []
  })
  const changes: Omit<AscSaveVersion, 'projectId' | 'versionId' | 'localizations'> = {}
  if (detail && edits.buildId && edits.buildId !== detail.version.build?.id)
    changes.buildId = edits.buildId
  if (detail && edits.releaseType && edits.releaseType !== detail.version.releaseType)
    changes.releaseType = edits.releaseType
  if (detail && edits.phased !== undefined && edits.phased !== Boolean(detail.version.phased))
    changes.phased = edits.phased
  if (detail && edits.copyright !== undefined && edits.copyright !== detail.copyright)
    changes.copyright = edits.copyright
  const dirty = changedTexts.length > 0 || Object.keys(changes).length > 0

  async function save() {
    setFailure(null)
    try {
      const saved = await appStoreActions.saveVersion({
        projectId,
        versionId,
        ...changes,
        localizations: changedTexts
      })
      setDetail(saved)
      setTexts({})
      setEdits({})
    } catch (error) {
      setFailure(appStoreFailure(error))
      throw error
    }
    onNotice(t('appStore.versionSaved', { version: version?.versionString ?? '' }))
    return 'done' as const
  }

  const close = () => (dirty ? setDiscarding(true) : onClose())
  const setText = (field: AscLocalizedField, value: string) => {
    if (!localization) return
    setTexts((all) => ({ ...all, [localization.id]: { ...all[localization.id], [field]: value } }))
  }
  const builds = version ? buildOptions(overview, version) : []
  const phased = edits.phased ?? Boolean(detail?.version.phased)
  const releaseType = edits.releaseType ?? detail?.version.releaseType ?? 'after_approval'

  return (
    <Dialog className="asc-dialog asc-editor" aria-labelledby={`${id}-title`} onClose={close}>
      <header className="asc-editor-head">
        <h2 id={`${id}-title`}>
          {t(editable ? 'appStore.editTitle' : 'appStore.viewTitle', {
            version: version?.versionString ?? ''
          })}
        </h2>
        {version ? (
          <Status tone={versionTone(version.state)}>
            {t(`appStore.version.${version.state}`)}
          </Status>
        ) : null}
        <IconButton
          className="asc-editor-close"
          icon={<XIcon size={16} />}
          label={t('appStore.close')}
          tooltip={t('appStore.close')}
          onClick={close}
        />
      </header>
      {!detail && !failure ? (
        <p className="asc-editor-loading">
          <LoaderIcon size={16} className="animate-spin" />
          {t('appStore.pane.loading')}
        </p>
      ) : null}
      {detail && version ? (
        <div className="asc-editor-body">
          <aside className="asc-editor-side asc-form">
            {!editable ? <p className="asc-editor-note">{t('appStore.lockedNote')}</p> : null}
            <label htmlFor={`${id}-build`}>
              <span>{t('appStore.confirmBuild')}</span>
              <Select
                id={`${id}-build`}
                value={edits.buildId ?? version.build?.id ?? ''}
                disabled={!editable}
                onChange={(event) => setEdits({ ...edits, buildId: event.target.value })}
              >
                {version.build ? null : <option value="">{t('appStore.pickBuild')}</option>}
                {builds.map((build) => (
                  <option key={build.id} value={build.id}>
                    {build.label}
                  </option>
                ))}
              </Select>
              {!builds.length ? <small>{t('appStore.noReadyBuilds')}</small> : null}
            </label>
            <label htmlFor={`${id}-release`}>
              <span>{t('appStore.releaseLabel')}</span>
              <Select
                id={`${id}-release`}
                value={releaseType}
                disabled={!editable || releaseType === 'scheduled'}
                onChange={(event) =>
                  setEdits({
                    ...edits,
                    releaseType: event.target.value as 'manual' | 'after_approval'
                  })
                }
              >
                <option value="after_approval">{t('appStore.release.after_approval')}</option>
                <option value="manual">{t('appStore.release.manual')}</option>
                {releaseType === 'scheduled' ? (
                  <option value="scheduled">{t('appStore.release.scheduled')}</option>
                ) : null}
              </Select>
            </label>
            <div className="asc-editor-switch">
              <span>
                <span id={`${id}-phased`}>{t('appStore.phasedLabel')}</span>
                <small>{t('appStore.phasedHelp')}</small>
              </span>
              <Switch
                aria-labelledby={`${id}-phased`}
                checked={phased}
                disabled={!editable}
                onCheckedChange={(value) => setEdits({ ...edits, phased: value })}
              />
            </div>
            <label htmlFor={`${id}-copyright`}>
              <span>{t('appStore.copyright')}</span>
              <input
                id={`${id}-copyright`}
                className="router-input"
                value={edits.copyright ?? detail.copyright}
                placeholder={t('appStore.copyrightPlaceholder')}
                maxLength={200}
                readOnly={!editable}
                onChange={(event) => setEdits({ ...edits, copyright: event.target.value })}
              />
            </label>
          </aside>
          <div className="asc-editor-main">
            {localization ? (
              <>
                {detail.localizations.length > 1 ? (
                  <label className="asc-editor-locale" htmlFor={`${id}-locale`}>
                    <span>{t('appStore.language')}</span>
                    <Select
                      id={`${id}-locale`}
                      value={localization.id}
                      onChange={(event) => setLocaleId(event.target.value)}
                    >
                      {detail.localizations.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.locale}
                          {changedTexts.some((change) => change.id === item.id) ? ' •' : ''}
                        </option>
                      ))}
                    </Select>
                  </label>
                ) : null}
                <div className="asc-form">
                  {FIELD_ORDER.map((field) => {
                    const value = texts[localization.id]?.[field] ?? localization[field]
                    const limit = ASC_TEXT_LIMITS[field]
                    const locked = !editable && !ALWAYS_EDITABLE.includes(field)
                    const rows = MULTILINE[field]
                    const fieldId = `${id}-${field}`
                    return (
                      <label key={field} htmlFor={fieldId}>
                        <span className="asc-field-head">
                          {t(`appStore.field.${field}`)}
                          <small data-over={value.length > limit || undefined}>
                            {value.length}/{limit}
                          </small>
                        </span>
                        {rows ? (
                          <textarea
                            id={fieldId}
                            className="asc-textarea"
                            rows={rows}
                            value={value}
                            maxLength={limit}
                            readOnly={locked}
                            onChange={(event) => setText(field, event.target.value)}
                          />
                        ) : (
                          <input
                            id={fieldId}
                            className="router-input"
                            type={field.endsWith('Url') ? 'url' : 'text'}
                            value={value}
                            maxLength={limit}
                            readOnly={locked}
                            spellCheck={!field.endsWith('Url')}
                            onChange={(event) => setText(field, event.target.value)}
                          />
                        )}
                        {field === 'keywords' ? <small>{t('appStore.keywordsHelp')}</small> : null}
                      </label>
                    )
                  })}
                </div>
                <VersionScreenshots
                  projectId={projectId}
                  localizationId={localization.id}
                  platform={version.platform}
                  editable={editable}
                />
              </>
            ) : (
              <p className="asc-empty">{t('appStore.noLocalizations')}</p>
            )}
          </div>
        </div>
      ) : null}
      {failure ? <ErrorLine failure={failure} /> : null}
      <footer>
        {dirty ? <span className="asc-editor-dirty">{t('appStore.unsaved')}</span> : null}
        <Button size="sm" variant="outline" onClick={close}>
          {t(dirty ? 'appStore.cancel' : 'appStore.close')}
        </Button>
        <ActionButton size="sm" disabled={!dirty} doneLabel={t('appStore.saved')} onAction={save}>
          {t('appStore.saveVersion')}
        </ActionButton>
      </footer>
      {discarding ? (
        <Dialog
          className="asc-dialog"
          aria-labelledby={`${id}-discard`}
          onClose={() => setDiscarding(false)}
        >
          <h2 id={`${id}-discard`}>{t('appStore.discardTitle')}</h2>
          <p>{t('appStore.discardBody')}</p>
          <footer>
            <Button size="sm" variant="outline" onClick={() => setDiscarding(false)}>
              {t('appStore.keepEditing')}
            </Button>
            <Button size="sm" variant="destructive" onClick={onClose}>
              {t('appStore.discard')}
            </Button>
          </footer>
        </Dialog>
      ) : null}
    </Dialog>
  )
}
