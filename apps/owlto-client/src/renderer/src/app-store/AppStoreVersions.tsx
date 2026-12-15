import type { Failure } from '@owlto/sdk/shared/app'
import {
  ASC_PLATFORMS,
  type AscOverview,
  type AscPlatform,
  type AscVersion,
  type AscVersionAction,
  ascCreateVersionSchema,
  ascVersionEditable
} from '@owlto/sdk/shared/app-store'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import { PlusIcon } from '@renderer/components/ui/icons'
import { Select } from '@renderer/components/ui/select'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMinuteClock, useRelativeTime } from '../app/relative-time'
import { ErrorLine, Section, Status, versionTone } from './parts'
import { appStoreActions, appStoreFailure } from './store'
import { VersionEditor } from './VersionEditor'
import './versions.css'

/** The version's review and release steps the user can take now. */
function actionsFor(version: AscVersion): AscVersionAction[] {
  if (ascVersionEditable(version.state)) return ['submit']
  if (version.state === 'waiting_for_review' || version.state === 'in_review')
    return ['cancel_review']
  if (version.state === 'awaiting_release') return ['release']
  if (version.state === 'live' && version.phased?.state === 'active')
    return ['pause_phased', 'complete_phased']
  if (version.state === 'live' && version.phased?.state === 'paused')
    return ['resume_phased', 'complete_phased']
  return []
}

function ActionDialog({
  projectId,
  version,
  action,
  onClose,
  onDone
}: {
  projectId: string
  version: AscVersion
  action: AscVersionAction
  onClose: () => void
  onDone: (message: string) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [failure, setFailure] = useState<Failure | null>(null)
  const name = version.versionString
  async function run() {
    setFailure(null)
    try {
      await appStoreActions.versionAction({ projectId, versionId: version.id, action })
    } catch (error) {
      setFailure(appStoreFailure(error))
      throw error
    }
    onDone(t(`appStore.action.${action}.done`, { version: name }))
  }
  return (
    <Dialog className="asc-dialog" aria-labelledby={`${id}-title`} onClose={onClose}>
      <h2 id={`${id}-title`}>{t(`appStore.action.${action}.title`, { version: name })}</h2>
      <p>{t(`appStore.action.${action}.body`)}</p>
      <dl className="asc-facts">
        <dt>{t('appStore.versionLabel')}</dt>
        <dd>
          {name} · {t(`appStore.platform.${version.platform}`)}
        </dd>
        <dt>{t('appStore.confirmBuild')}</dt>
        <dd>{version.build ? version.build.buildNumber : t('appStore.noBuildChosen')}</dd>
      </dl>
      {failure ? <ErrorLine failure={failure} /> : null}
      <footer>
        <Button size="sm" variant="outline" onClick={onClose}>
          {t('appStore.cancel')}
        </Button>
        <ActionButton size="sm" onAction={run}>
          {t(`appStore.action.${action}.button`)}
        </ActionButton>
      </footer>
    </Dialog>
  )
}

function NewVersionDialog({
  overview,
  onClose,
  onCreated
}: {
  overview: AscOverview
  onClose: () => void
  onCreated: (version: AscVersion) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [platform, setPlatform] = useState<AscPlatform>(overview.versions[0]?.platform ?? 'IOS')
  const [versionString, setVersionString] = useState('')
  const [failure, setFailure] = useState<Failure | null>(null)
  const input = { projectId: overview.projectId, platform, versionString: versionString.trim() }
  const valid = ascCreateVersionSchema.safeParse(input).success
  async function create() {
    setFailure(null)
    try {
      onCreated(await appStoreActions.createVersion(input))
    } catch (error) {
      setFailure(appStoreFailure(error))
      throw error
    }
  }
  return (
    <Dialog className="asc-dialog" aria-labelledby={`${id}-title`} onClose={onClose}>
      <h2 id={`${id}-title`}>{t('appStore.newVersionTitle')}</h2>
      <div className="asc-form">
        <div className="asc-form-pair">
          <label htmlFor={`${id}-version`}>
            <span>{t('appStore.versionLabel')}</span>
            <input
              id={`${id}-version`}
              className="router-input"
              value={versionString}
              placeholder="1.2.0"
              spellCheck={false}
              maxLength={20}
              onChange={(event) => setVersionString(event.target.value)}
            />
          </label>
          <label htmlFor={`${id}-platform`}>
            <span>{t('appStore.platformLabel')}</span>
            <Select
              id={`${id}-platform`}
              value={platform}
              onChange={(event) => setPlatform(event.target.value as AscPlatform)}
            >
              {ASC_PLATFORMS.map((value) => (
                <option key={value} value={value}>
                  {t(`appStore.platform.${value}`)}
                </option>
              ))}
            </Select>
          </label>
        </div>
      </div>
      <p>{t('appStore.newVersionNote')}</p>
      {failure ? <ErrorLine failure={failure} /> : null}
      <footer>
        <Button size="sm" variant="outline" onClick={onClose}>
          {t('appStore.cancel')}
        </Button>
        <ActionButton size="sm" disabled={!valid} onAction={create}>
          {t('appStore.createVersion')}
        </ActionButton>
      </footer>
    </Dialog>
  )
}

/** The App Store review section: versions, their state, and the next step for each. */
export function Versions({
  overview,
  onNotice
}: {
  overview: AscOverview
  onNotice: (text: string) => void
}) {
  const { t } = useTranslation()
  const now = useMinuteClock()
  const relative = useRelativeTime()
  const [creating, setCreating] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [pending, setPending] = useState<{ version: AscVersion; action: AscVersionAction } | null>(
    null
  )
  const platforms = new Set(overview.versions.map((version) => version.platform))
  const editing = overview.versions.find((version) => version.id === editingId)
  return (
    <Section
      title={t('appStore.review')}
      action={
        <Button
          size="sm"
          variant="outline"
          className="asc-section-action"
          onClick={() => setCreating(true)}
        >
          <PlusIcon size={14} />
          {t('appStore.newVersion')}
        </Button>
      }
    >
      {overview.versions.length ? (
        <ul className="asc-rows">
          {overview.versions.map((version) => {
            const actions = actionsFor(version)
            const missingBuild = actions.includes('submit') && !version.build
            return (
              <li key={version.id} className="asc-version">
                <div className="asc-row">
                  <span className="asc-row-text">
                    <strong>
                      {version.versionString}
                      {platforms.size > 1 ? ` · ${t(`appStore.platform.${version.platform}`)}` : ''}
                    </strong>
                    <small>
                      {version.build
                        ? t('appStore.withBuild', { build: version.build.buildNumber })
                        : t('appStore.noBuildChosen')}
                      {' · '}
                      {t('appStore.created', { time: relative(version.createdAt, now) })}
                    </small>
                  </span>
                  <Status tone={versionTone(version.state)}>
                    {t(`appStore.version.${version.state}`)}
                  </Status>
                </div>
                {version.phased && version.phased.state !== 'inactive' ? (
                  <p className="asc-version-note">
                    {t(`appStore.phased.${version.phased.state}`, { day: version.phased.day })}
                  </p>
                ) : null}
                {missingBuild ? (
                  <p className="asc-version-note">{t('appStore.chooseBuildFirst')}</p>
                ) : null}
                {version.state !== 'removed' ? (
                  <div className="asc-version-actions">
                    <Button size="sm" variant="ghost" onClick={() => setEditingId(version.id)}>
                      {t(
                        ascVersionEditable(version.state)
                          ? 'appStore.editVersion'
                          : 'appStore.viewVersion'
                      )}
                    </Button>
                    {actions.map((action) => (
                      <Button
                        key={action}
                        size="sm"
                        variant={
                          action === 'submit' || action === 'release' ? 'default' : 'outline'
                        }
                        disabled={action === 'submit' && missingBuild}
                        onClick={() => setPending({ version, action })}
                      >
                        {t(`appStore.action.${action}.button`)}
                      </Button>
                    ))}
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="asc-empty">{t('appStore.noVersions')}</p>
      )}
      {creating ? (
        <NewVersionDialog
          overview={overview}
          onClose={() => setCreating(false)}
          onCreated={(version) => {
            setCreating(false)
            setEditingId(version.id)
            onNotice(t('appStore.versionCreated', { version: version.versionString }))
          }}
        />
      ) : null}
      {pending ? (
        <ActionDialog
          projectId={overview.projectId}
          version={pending.version}
          action={pending.action}
          onClose={() => setPending(null)}
          onDone={(message) => {
            setPending(null)
            onNotice(message)
          }}
        />
      ) : null}
      {editingId ? (
        <VersionEditor
          overview={overview}
          versionId={editingId}
          fallback={editing ?? null}
          onClose={() => setEditingId(null)}
          onNotice={onNotice}
        />
      ) : null}
    </Section>
  )
}
