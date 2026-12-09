import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { ChevronDownIcon, ChevronRightIcon, FolderOpenIcon } from '@renderer/components/ui/icons'
import { Select } from '@renderer/components/ui/select'
import { Switch } from '@renderer/components/ui/switch'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Project } from '../../../shared/app'
import {
  DEFAULT_REMOTE,
  PROJECT_INSTRUCTIONS_LIMIT,
  type ProjectGitRefs,
  type ProjectInstructions,
  type ProjectSettings
} from '../../../shared/projects'
import { isWithin, normalizePath } from '../../../shared/workspace'
import { ProjectAppStorePage } from '../app-store/SettingsAppStore'
import { AgentModelRows } from './AgentModelRows'
import { DraftText } from './DraftText'
import { ProjectIconSetting } from './ProjectIconSetting'
import { SettingRow } from './SettingRow'
import { ProjectAgentsPage } from './SettingsProjectAgents'
import { useAppStore } from './store'
import { useWorkspaceStore } from './workspace'

/** Saves a change to one project, merging it into the project as it is now. */
function useProjectSaver(project: Project) {
  const saveProject = useAppStore((s) => s.saveProject)
  return (change: { name?: string; settings?: Partial<ProjectSettings> }) =>
    saveProject({
      id: project.id,
      name: change.name ?? project.name,
      settings: { ...project.settings, ...change.settings }
    })
}

function GeneralPage({ project }: { project: Project }) {
  const { t } = useTranslation()
  const save = useProjectSaver(project)
  const descriptionLabel = useId()
  return (
    <section className="owlto-settings-section">
      <h2>{t('projectSettings.page.general')}</h2>
      <SettingRow
        label={t('projectSettings.name')}
        htmlFor="project-name"
        description={t('projectSettings.nameHelp')}
      >
        <DraftText
          id="project-name"
          single
          required
          className="router-input"
          maxLength={100}
          value={project.name}
          onCommit={(name) => void save({ name })}
        />
      </SettingRow>
      <ProjectIconSetting project={project} onSave={(settings) => void save({ settings })} />
      {project.fixed === 'apps' ? (
        <>
          <AppsFolderRow path={project.path} />
          <MiniappAiRows />
        </>
      ) : (
        <SettingRow
          label={t('projectSettings.location')}
          description={t('projectSettings.locationHelp')}
          detail={<code className="owlto-path">{project.path}</code>}
        />
      )}
      <SettingRow
        label={t('projectSettings.description')}
        labelId={descriptionLabel}
        description={t('projectSettings.descriptionHelp')}
        detail={
          <DraftText
            className="owlto-setting-textarea"
            aria-labelledby={descriptionLabel}
            maxLength={500}
            placeholder={t('projectSettings.descriptionPlaceholder')}
            value={project.settings.description}
            onCommit={(description) => void save({ settings: { description } })}
          />
        }
      />
      <MergeBackRow project={project} />
    </section>
  )
}

/** For a project made from a workspace folder: hands the folder and its work back to the Workspace. */
function MergeBackRow({ project }: { project: Project }) {
  const { t } = useTranslation()
  const root = useWorkspaceStore((s) => s.listing?.root ?? null)
  const refresh = useWorkspaceStore((s) => s.refresh)
  const mergeBack = useWorkspaceStore((s) => s.mergeBack)
  useEffect(() => {
    void refresh()
  }, [refresh])
  if (!root || normalizePath(project.path) === normalizePath(root) || !isWithin(project.path, root))
    return null
  return (
    <SettingRow label={t('workspace.mergeBackTitle')} description={t('workspace.mergeBackBody')}>
      <ActionButton
        size="sm"
        variant="outline"
        onAction={async () => ((await mergeBack(project.id)) ? 'done' : 'quiet')}
      >
        {t('workspace.mergeBack')}
      </ActionButton>
    </SettingRow>
  )
}

/** Options with the saved value kept even when the repository no longer has it. */
const withSaved = (list: string[], saved: string | null) =>
  saved && !list.includes(saved) ? [saved, ...list] : list

/**
 * The Apps project's folder, which the user may move. Apps already in the old folder stay
 * there; the row says so before the user picks.
 */
function AppsFolderRow({ path }: { path: string }) {
  const { t } = useTranslation()
  const custom = useAppStore((s) => s.settings.appsPath)
  const selectAppsFolder = useAppStore((s) => s.selectAppsFolder)
  const resetAppsFolder = useAppStore((s) => s.resetAppsFolder)
  return (
    <SettingRow
      label={t('projectSettings.appsFolder')}
      description={t('projectSettings.appsFolderHelp')}
      detail={<code className="owlto-path">{path}</code>}
    >
      <div className="owlto-settings-actions">
        {custom ? (
          <ActionButton size="sm" variant="ghost" onAction={resetAppsFolder}>
            {t('projectSettings.appsFolderReset')}
          </ActionButton>
        ) : null}
        <ActionButton
          size="sm"
          variant="outline"
          icon={<FolderOpenIcon size={16} />}
          // The new path appears in the row, so the button only needs to show it is working.
          onAction={async () => void (await selectAppsFolder())}
        >
          {t('projectSettings.appsFolderChoose')}
        </ActionButton>
      </div>
    </SettingRow>
  )
}

/** Which agent and model answer mini apps' AI calls; a smaller model answers much faster. */
function MiniappAiRows() {
  const { t } = useTranslation()
  const settings = useAppStore((s) => s.settings)
  const saveSettings = useAppStore((s) => s.saveSettings)
  const miniapps = settings.miniapps
  return (
    <AgentModelRows
      id="miniapp-ai"
      value={{
        provider: miniapps.aiProvider,
        claudeModel: miniapps.aiClaudeModel,
        codexModel: miniapps.aiCodexModel
      }}
      onChange={(next) =>
        void saveSettings({
          ...settings,
          miniapps: {
            aiProvider: next.provider === undefined ? miniapps.aiProvider : next.provider,
            aiClaudeModel:
              next.claudeModel === undefined ? miniapps.aiClaudeModel : next.claudeModel,
            aiCodexModel: next.codexModel === undefined ? miniapps.aiCodexModel : next.codexModel
          }
        })
      }
      labels={{
        provider: t('projectSettings.miniappAiProvider'),
        providerDefault: 'projectSettings.miniappAiProviderDefault',
        model: t('projectSettings.miniappAiModel'),
        providerHelp: t('projectSettings.miniappAiProviderHelp'),
        modelHelp: t('projectSettings.miniappAiModelHelp')
      }}
    />
  )
}

function GitPage({ project }: { project: Project }) {
  const { t } = useTranslation()
  const save = useProjectSaver(project)
  const projectGitRefs = useAppStore((s) => s.projectGitRefs)
  const worktrees = useAppStore((s) => s.settings.router.worktrees)
  const showRouterSettings = useAppStore((s) => s.showRouterSettings)
  const [refs, setRefs] = useState<ProjectGitRefs | null | 'loading'>('loading')
  useEffect(() => {
    let live = true
    setRefs('loading')
    void projectGitRefs(project.id).then((value) => {
      if (live) setRefs(value)
    })
    return () => {
      live = false
    }
  }, [project.id, projectGitRefs])
  const git = project.settings.git
  const saveGit = (change: Partial<ProjectSettings['git']>) =>
    void save({ settings: { git: { ...git, ...change } } })
  const remoteBranches = refs && refs !== 'loading' ? refs.remoteBranches : []
  const localBranches = refs && refs !== 'loading' ? refs.branches : []
  const local =
    git.baseBranch && !remoteBranches.includes(git.baseBranch)
      ? withSaved(localBranches, git.baseBranch)
      : localBranches
  const remotes = withSaved(refs && refs !== 'loading' ? refs.remotes : [], git.remote)
  return (
    <section className="owlto-settings-section">
      <h2>{t('projectSettings.page.git')}</h2>
      <p>{t('projectSettings.gitBody')}</p>
      {worktrees ? null : (
        <p className="owlto-note">
          {t('projectSettings.worktreesOff')}
          <Button
            size="custom"
            variant="link"
            className="owlto-inline-link"
            onClick={() => showRouterSettings('workers')}
          >
            {t('projectSettings.openRouterSettings')}
          </Button>
        </p>
      )}
      {refs === 'loading' ? (
        <p className="owlto-note">{t('projectSettings.loadingRefs')}</p>
      ) : refs === null ? (
        <p className="owlto-note">{t('projectSettings.notGit')}</p>
      ) : (
        <>
          <SettingRow
            label={t('projectSettings.baseBranch')}
            htmlFor="project-base-branch"
            description={t('projectSettings.baseBranchHelp')}
          >
            <Select
              id="project-base-branch"
              value={git.baseBranch ?? ''}
              onChange={(event) => saveGit({ baseBranch: event.target.value || null })}
            >
              <option value="">{t('projectSettings.baseBranch.head')}</option>
              {remoteBranches.length ? (
                <optgroup label={t('projectSettings.remoteBranches')}>
                  {remoteBranches.map((ref) => (
                    <option value={ref} key={ref}>
                      {ref}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              {local.length ? (
                <optgroup label={t('projectSettings.localBranches')}>
                  {local.map((ref) => (
                    <option value={ref} key={ref}>
                      {ref}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </Select>
          </SettingRow>
          <SettingRow
            label={t('projectSettings.remote')}
            htmlFor="project-remote"
            description={t('projectSettings.remoteHelp')}
          >
            <Select
              id="project-remote"
              value={git.remote ?? DEFAULT_REMOTE}
              onChange={(event) =>
                saveGit({
                  remote: event.target.value === DEFAULT_REMOTE ? null : event.target.value
                })
              }
            >
              {withSaved(remotes, DEFAULT_REMOTE).map((remote) => (
                <option value={remote} key={remote}>
                  {remote}
                </option>
              ))}
            </Select>
          </SettingRow>
          <SettingRow
            label={t('projectSettings.deletePushedBranches')}
            htmlFor="project-delete-pushed"
            description={t('projectSettings.deletePushedBranchesHelp')}
          >
            <Switch
              id="project-delete-pushed"
              checked={git.deletePushedBranches}
              onCheckedChange={(deletePushedBranches) => saveGit({ deletePushedBranches })}
            />
          </SettingRow>
        </>
      )}
    </section>
  )
}

const INSTRUCTION_KINDS = ['general', 'codeReview', 'pullRequest'] as const satisfies ReadonlyArray<
  keyof ProjectInstructions
>

function InstructionRow({
  project,
  kind
}: {
  project: Project
  kind: (typeof INSTRUCTION_KINDS)[number]
}) {
  const { t } = useTranslation()
  const save = useProjectSaver(project)
  const value = project.settings.instructions[kind]
  const [open, setOpen] = useState(() => kind === 'general' || value.trim() !== '')
  const labelId = useId()
  const fieldId = useId()
  const name = t(`projectSettings.instructions.${kind}`)
  const toggle = t(open ? 'projectSettings.collapse' : 'projectSettings.expand', { name })
  return (
    <SettingRow
      label={name}
      labelId={labelId}
      description={t(`projectSettings.instructions.${kind}Help`)}
      detail={
        open ? (
          <DraftText
            id={fieldId}
            className="owlto-setting-textarea code"
            aria-labelledby={labelId}
            maxLength={PROJECT_INSTRUCTIONS_LIMIT}
            placeholder={t('projectSettings.instructionsPlaceholder')}
            value={value}
            onCommit={(text) =>
              void save({
                settings: { instructions: { ...project.settings.instructions, [kind]: text } }
              })
            }
          />
        ) : null
      }
    >
      <Button
        size="custom"
        variant="ghost"
        className="owlto-setting-disclosure"
        aria-label={toggle}
        aria-expanded={open}
        aria-controls={open ? fieldId : undefined}
        onClick={() => setOpen(!open)}
      >
        {open ? <ChevronDownIcon size={17} /> : <ChevronRightIcon size={17} />}
      </Button>
    </SettingRow>
  )
}

function InstructionsPage({ project }: { project: Project }) {
  const { t } = useTranslation()
  return (
    <section className="owlto-settings-section">
      <h2>{t('projectSettings.page.instructions')}</h2>
      <p>{t('projectSettings.instructionsBody')}</p>
      {INSTRUCTION_KINDS.map((kind) => (
        <InstructionRow key={kind} project={project} kind={kind} />
      ))}
    </section>
  )
}

function AppStorePage({ project }: { project: Project }) {
  const save = useProjectSaver(project)
  return (
    <ProjectAppStorePage project={project} save={(appStore) => save({ settings: { appStore } })} />
  )
}

const PAGES = {
  general: GeneralPage,
  agents: ProjectAgentsPage,
  git: GitPage,
  instructions: InstructionsPage,
  appStore: AppStorePage
}

/** The page of one project's settings that the Settings navigation selected. */
export function ProjectSettingsPane() {
  const { t } = useTranslation()
  const target = useAppStore((s) => s.settingsProject)
  const project = useAppStore((s) => s.projects.find((p) => p.id === target?.projectId))
  if (!target || !project)
    return (
      <section className="owlto-settings-section">
        <p className="owlto-note">{t('projectSettings.missing')}</p>
      </section>
    )
  const Page = PAGES[target.page]
  return <Page project={project} />
}
