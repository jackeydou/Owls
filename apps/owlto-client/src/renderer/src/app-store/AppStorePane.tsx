import { ActionButton, ActionIconButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import {
  AppStoreIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  LoaderIcon,
  RefreshIcon,
  UserIcon
} from '@renderer/components/ui/icons'
import { Select } from '@renderer/components/ui/select'
import { useEffect, useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Failure, Project } from '../../../shared/app'
import {
  ASC_WHAT_TO_TEST_LIMIT,
  type AscBetaGroup,
  type AscBuild,
  type AscOverview,
  ascInviteSchema
} from '../../../shared/app-store'
import { useMinuteClock, useRelativeTime } from '../app/relative-time'
import { useAppStore } from '../app/store'
import { Reviews } from './AppStoreReviews'
import { Sales } from './AppStoreSales'
import { Versions } from './AppStoreVersions'
import { betaTone, ErrorLine, Section, Status } from './parts'
import { useAscAccounts } from './SettingsAppStore'
import { appStoreActions, appStoreFailure, useAppStoreStore } from './store'
import './app-store.css'
import './reports.css'

function buildLabel(build: AscBuild) {
  return `${build.version} (${build.buildNumber})`
}

function BuildStatus({ build }: { build: AscBuild }) {
  const { t } = useTranslation()
  if (build.processing === 'processing')
    return <Status tone="busy">{t('appStore.build.processing')}</Status>
  if (build.processing !== 'valid')
    return <Status tone="bad">{t(`appStore.build.${build.processing}`)}</Status>
  // External testing says more once a build left internal-only testing.
  const state =
    build.external === 'other' || build.external === 'ready' ? build.internal : build.external
  return <Status tone={betaTone(state)}>{t(`appStore.beta.${state}`)}</Status>
}

const canDistribute = (build: AscBuild) =>
  build.processing === 'valid' && build.internal !== 'expired' && build.internal !== 'processing'

function DistributeForm({
  projectId,
  build,
  groups,
  onDone
}: {
  projectId: string
  build: AscBuild
  groups: AscBetaGroup[]
  onDone: (message: string) => void
}) {
  const { t } = useTranslation()
  const textId = useId()
  const [picked, setPicked] = useState<string[]>([])
  const [whatToTest, setWhatToTest] = useState(build.whatToTest)
  const [confirming, setConfirming] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const chosen = groups.filter((group) => picked.includes(group.id))
  const external = chosen.some((group) => !group.internal)
  const testers = chosen.reduce((sum, group) => sum + group.testers, 0)
  const toggle = (id: string) =>
    setPicked((list) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]))
  async function distribute() {
    setFailure(null)
    try {
      const result = await appStoreActions.distribute({
        projectId,
        buildId: build.id,
        groupIds: picked,
        whatToTest
      })
      setConfirming(false)
      onDone(
        t(result.submittedForReview ? 'appStore.distributedReview' : 'appStore.distributed', {
          build: buildLabel(build)
        })
      )
    } catch (error) {
      setFailure(appStoreFailure(error))
      throw error
    }
  }
  return (
    <div className="asc-distribute">
      <span className="asc-label">{t('appStore.distributeTo')}</span>
      <div className="asc-chips">
        {groups.map((group) => {
          const already = build.groupIds.includes(group.id)
          const on = already || picked.includes(group.id)
          return (
            <button
              key={group.id}
              type="button"
              className="asc-chip"
              aria-pressed={on}
              disabled={already}
              aria-label={already ? `${group.name} · ${t('appStore.inGroup')}` : undefined}
              onClick={() => toggle(group.id)}
            >
              {on ? <CheckIcon size={12} /> : null}
              {group.name} · {group.testers}
            </button>
          )
        })}
      </div>
      <label className="asc-label" htmlFor={textId}>
        {t('appStore.whatToTest')}
      </label>
      <textarea
        id={textId}
        className="asc-textarea"
        rows={3}
        maxLength={ASC_WHAT_TO_TEST_LIMIT}
        placeholder={t('appStore.whatToTestPlaceholder')}
        value={whatToTest}
        onChange={(event) => setWhatToTest(event.target.value)}
      />
      {failure && !confirming ? <ErrorLine failure={failure} /> : null}
      <footer>
        {external ? <span className="asc-note">{t('appStore.externalNote')}</span> : <span />}
        <Button size="sm" disabled={!picked.length} onClick={() => setConfirming(true)}>
          {t('appStore.distribute')}
        </Button>
      </footer>
      {confirming ? (
        <Dialog
          className="asc-dialog"
          aria-labelledby={`${textId}-confirm`}
          onClose={() => setConfirming(false)}
        >
          <h2 id={`${textId}-confirm`}>
            {t('appStore.confirmDistribute', { build: buildLabel(build) })}
          </h2>
          <p>
            {t(external ? 'appStore.confirmDistributeExternal' : 'appStore.confirmDistributeBody')}
          </p>
          <dl className="asc-facts">
            <dt>{t('appStore.confirmBuild')}</dt>
            <dd>{buildLabel(build)}</dd>
            <dt>{t('appStore.confirmGroups')}</dt>
            <dd>{chosen.map((group) => group.name).join(', ')}</dd>
            <dt>{t('appStore.confirmTesters')}</dt>
            <dd>{testers}</dd>
          </dl>
          {failure ? <ErrorLine failure={failure} /> : null}
          <footer>
            <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
              {t('appStore.cancel')}
            </Button>
            <ActionButton size="sm" onAction={distribute}>
              {t(external ? 'appStore.distributeAndSubmit' : 'appStore.distribute')}
            </ActionButton>
          </footer>
        </Dialog>
      ) : null}
    </div>
  )
}

function Builds({
  overview,
  onNotice
}: {
  overview: AscOverview
  onNotice: (text: string) => void
}) {
  const { t } = useTranslation()
  const now = useMinuteClock()
  const relative = useRelativeTime()
  const [openId, setOpenId] = useState<string | null>(null)
  return (
    <Section title={t('appStore.builds')} meta={String(overview.builds.length)}>
      {overview.builds.length ? (
        <ul className="asc-rows">
          {overview.builds.map((build) => {
            const open = openId === build.id
            const groups = build.groupIds
              .map((id) => overview.groups.find((group) => group.id === id)?.name)
              .filter(Boolean)
            return (
              <li key={build.id} data-open={open || undefined}>
                <button
                  type="button"
                  className="asc-row"
                  aria-expanded={canDistribute(build) ? open : undefined}
                  disabled={!canDistribute(build)}
                  onClick={() => setOpenId(open ? null : build.id)}
                >
                  <span className="asc-row-text">
                    <strong>{buildLabel(build)}</strong>
                    <small>
                      {t('appStore.uploaded', { time: relative(build.uploadedAt, now) })}
                      {groups.length ? ` · ${groups.join(', ')}` : ''}
                    </small>
                  </span>
                  <BuildStatus build={build} />
                  {canDistribute(build) ? (
                    open ? (
                      <ChevronDownIcon size={14} className="asc-chevron" />
                    ) : (
                      <ChevronRightIcon size={14} className="asc-chevron" />
                    )
                  ) : null}
                </button>
                {open ? (
                  <DistributeForm
                    projectId={overview.projectId}
                    build={build}
                    groups={overview.groups}
                    onDone={(message) => {
                      setOpenId(null)
                      onNotice(message)
                    }}
                  />
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="asc-empty">{t('appStore.noBuilds')}</p>
      )}
    </Section>
  )
}

function InviteDialog({
  overview,
  onClose,
  onDone
}: {
  overview: AscOverview
  onClose: () => void
  onDone: (message: string) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [groupId, setGroupId] = useState(overview.groups[0]?.id ?? '')
  const [email, setEmail] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [failure, setFailure] = useState<Failure | null>(null)
  const input = { projectId: overview.projectId, groupId, email: email.trim(), firstName, lastName }
  const valid = ascInviteSchema.safeParse(input).success
  async function send() {
    setFailure(null)
    try {
      await appStoreActions.invite(input)
    } catch (error) {
      setFailure(appStoreFailure(error))
      throw error
    }
    onDone(t('appStore.invited', { email: input.email }))
  }
  return (
    <Dialog className="asc-dialog" aria-labelledby={`${id}-title`} onClose={onClose}>
      <h2 id={`${id}-title`}>{t('appStore.inviteTitle')}</h2>
      <div className="asc-form">
        <label htmlFor={`${id}-group`}>
          <span>{t('appStore.inviteGroup')}</span>
          <Select
            id={`${id}-group`}
            value={groupId}
            onChange={(event) => setGroupId(event.target.value)}
          >
            {overview.groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name} · {t(group.internal ? 'appStore.internal' : 'appStore.external')}
              </option>
            ))}
          </Select>
        </label>
        <label htmlFor={`${id}-email`}>
          <span>{t('appStore.email')}</span>
          <input
            id={`${id}-email`}
            className="router-input"
            type="email"
            value={email}
            autoFocus
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <div className="asc-form-pair">
          <label htmlFor={`${id}-first`}>
            <span>{t('appStore.firstName')}</span>
            <input
              id={`${id}-first`}
              className="router-input"
              value={firstName}
              maxLength={100}
              onChange={(event) => setFirstName(event.target.value)}
            />
          </label>
          <label htmlFor={`${id}-last`}>
            <span>{t('appStore.lastName')}</span>
            <input
              id={`${id}-last`}
              className="router-input"
              value={lastName}
              maxLength={100}
              onChange={(event) => setLastName(event.target.value)}
            />
          </label>
        </div>
      </div>
      <p>{t('appStore.inviteNote')}</p>
      {failure ? <ErrorLine failure={failure} /> : null}
      <footer>
        <Button size="sm" variant="outline" onClick={onClose}>
          {t('appStore.cancel')}
        </Button>
        <ActionButton size="sm" disabled={!valid} onAction={send}>
          {t('appStore.sendInvite')}
        </ActionButton>
      </footer>
    </Dialog>
  )
}

function TestFlight({
  overview,
  onNotice
}: {
  overview: AscOverview
  onNotice: (text: string) => void
}) {
  const { t } = useTranslation()
  const [inviting, setInviting] = useState(false)
  const latest = (group: AscBetaGroup) =>
    overview.builds.find((build) => build.groupIds.includes(group.id))
  return (
    <Section
      title={t('appStore.testflight')}
      meta={String(overview.groups.length)}
      action={
        overview.groups.length ? (
          <Button
            size="sm"
            variant="outline"
            className="asc-section-action"
            onClick={() => setInviting(true)}
          >
            <UserIcon size={14} />
            {t('appStore.invite')}
          </Button>
        ) : null
      }
    >
      {overview.groups.length ? (
        <ul className="asc-rows">
          {overview.groups.map((group) => {
            const build = latest(group)
            return (
              <li key={group.id}>
                <div className="asc-row">
                  <span className="asc-row-text">
                    <strong>{group.name}</strong>
                    <small>
                      {t(group.internal ? 'appStore.internal' : 'appStore.external')} ·{' '}
                      {t('appStore.groupMeta', { count: group.testers })}
                      {group.publicLink ? ` · ${t('appStore.publicLink')}` : ''}
                    </small>
                  </span>
                  {build ? <span className="asc-row-side">{buildLabel(build)}</span> : null}
                </div>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="asc-empty">{t('appStore.noGroups')}</p>
      )}
      {inviting ? (
        <InviteDialog
          overview={overview}
          onClose={() => setInviting(false)}
          onDone={(message) => {
            setInviting(false)
            onNotice(message)
          }}
        />
      ) : null}
    </Section>
  )
}

/** The projects whose App Store panel can show, sorted by name. */
function useLinkedProjects(): Project[] {
  const projects = useAppStore((s) => s.projects)
  return useMemo(() => projects.filter((project) => project.settings.appStore?.enabled), [projects])
}

/** Whether the right sidebar offers the App Store tab: some project has it on. */
/** The App Store tab's icon, with a dot while a status poll has news the user hasn't seen. */
export function AppStoreTabIcon() {
  const { t } = useTranslation()
  const linked = useLinkedProjects()
  const news = useAppStoreStore((s) => linked.some((project) => s.unseen[project.id]))
  return (
    <span className="asc-tab-icon">
      <AppStoreIcon size={18} />
      {news ? (
        <>
          <i className="asc-tab-dot" aria-hidden />
          <span className="sr-only">{t('appStore.tabNews')}</span>
        </>
      ) : null}
    </span>
  )
}

export function useAppStoreTabVisible(): boolean {
  return useLinkedProjects().length > 0
}

/** The right sidebar's App Store panel: one linked app at a time. */
export function AppStorePane() {
  const { t } = useTranslation()
  const linked = useLinkedProjects()
  const accounts = useAscAccounts()
  const routerProjectId = useAppStore((s) => s.routerProjectId)
  const showSettings = useAppStore((s) => s.showSettings)
  const showProjectSettings = useAppStore((s) => s.showProjectSettings)
  const picked = useAppStoreStore((s) => s.pickedProjectId)
  const project =
    linked.find((item) => item.id === picked) ??
    linked.find((item) => item.id === routerProjectId) ??
    linked[0] ??
    null
  const state = useAppStoreStore((s) => (project ? s.overviews[project.id] : undefined))
  const now = useMinuteClock()
  const relative = useRelativeTime()
  const [notice, setNotice] = useState<string | null>(null)
  const pickerId = useId()

  useEffect(() => {
    if (project && !state) void appStoreActions.refresh(project.id)
  }, [project, state])
  useEffect(() => {
    if (project) appStoreActions.markSeen(project.id)
  }, [project])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 5000)
    return () => clearTimeout(timer)
  }, [notice])

  if (!project) {
    return (
      <section
        className="router-right-pane asc-pane asc-pane-empty"
        aria-label={t('router.panel.appStore')}
      >
        <AppStoreIcon size={28} />
        <p>{t('appStore.pane.none')}</p>
        <span>{t('appStore.pane.noneHelp')}</span>
        <Button size="sm" variant="outline" onClick={() => showSettings('appStore')}>
          {t('appStore.pane.openSettings')}
        </Button>
      </section>
    )
  }
  const link = project.settings.appStore
  const account = accounts?.find((item) => item.id === link?.accountId)
  const data = state?.data ?? null
  return (
    <section className="router-right-pane asc-pane" aria-label={t('router.panel.appStore')}>
      <header className="asc-head">
        <span className="asc-app-icon" aria-hidden>
          {(link?.appName || project.name).slice(0, 1).toUpperCase()}
        </span>
        <div className="asc-head-text">
          {linked.length > 1 ? (
            <Select
              id={pickerId}
              className="asc-picker"
              aria-label={t('appStore.pane.pickProject')}
              value={project.id}
              onChange={(event) => appStoreActions.pickProject(event.target.value)}
            >
              {linked.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.settings.appStore?.appName || item.name}
                </option>
              ))}
            </Select>
          ) : (
            <strong>{link?.appName || project.name}</strong>
          )}
          <small>{[link?.bundleId, account?.name].filter(Boolean).join(' · ')}</small>
        </div>
        {data ? (
          <small className="asc-updated">
            {t('appStore.pane.updated', { time: relative(data.fetchedAt, now) })}
          </small>
        ) : null}
        <ActionIconButton
          size="sm"
          label={t('appStore.pane.refresh')}
          tooltip={t('appStore.pane.refresh')}
          tooltipSide="left"
          icon={<RefreshIcon size={16} />}
          onAction={() =>
            Promise.all([
              appStoreActions.refresh(project.id),
              useAppStoreStore.getState().sales[project.id]
                ? appStoreActions.loadSales(project.id)
                : null
            ])
          }
        />
      </header>
      {notice ? (
        <p className="asc-notice" role="status">
          <CheckIcon size={14} />
          {notice}
        </p>
      ) : null}
      {state?.status === 'failed' ? (
        <div className="asc-pane-failure">
          <ErrorLine failure={state.failure} />
          {state.failure.code === 'asc_account_missing' ? (
            <Button size="sm" variant="outline" onClick={() => showSettings('appStore')}>
              {t('appStore.project.addHere')}
            </Button>
          ) : state.failure.code === 'asc_not_enabled' ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => showProjectSettings(project.id, 'appStore')}
            >
              {t('appStore.pane.openSettings')}
            </Button>
          ) : (
            <ActionButton
              size="sm"
              variant="outline"
              onAction={() => appStoreActions.refresh(project.id)}
            >
              {t('appStore.pane.retry')}
            </ActionButton>
          )}
        </div>
      ) : null}
      {data ? (
        <div className="asc-scroll">
          <Builds overview={data} onNotice={setNotice} />
          <TestFlight overview={data} onNotice={setNotice} />
          <Versions overview={data} onNotice={setNotice} />
          <Sales projectId={project.id} />
          <Reviews overview={data} onNotice={setNotice} />
        </div>
      ) : state?.status !== 'failed' ? (
        <p className="asc-loading" role="status">
          <LoaderIcon size={15} className="animate-spin" />
          {t('appStore.pane.loading')}
        </p>
      ) : null}
    </section>
  )
}
