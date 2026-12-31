import type { Project, Router } from '@owlto/sdk/shared/app'
import { channelsOf, isMainInbox, isOwnThread } from '@owlto/sdk/shared/conversation'
import type { RouterWorker } from '@owlto/sdk/shared/router'
import { WORKSPACE_ID } from '@owlto/sdk/shared/workspace'
import { IconButton } from '@renderer/components/ui/icon-button'
import {
  ArrowUpIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  HashtagIcon,
  LoaderIcon,
  PlusIcon
} from '@renderer/components/ui/icons'
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuLabel,
  MenuTrigger
} from '@renderer/components/ui/menu'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../../app/store'
import { useViewingRemote } from '../../remote/viewing'
import { DraftAttachmentChips, useDraftAttachments } from '../DraftAttachments'
import { threadHome } from '../homes'
import { ProjectIcon } from '../ProjectIcon'
import { DraftCards, DraftInput, DraftTarget, MentionMenu, useRouterDraft } from '../RouterDraft'
import { useThreadsHidden, useViewedHasGeneral } from '../single-thread'
import { useRouterStore } from '../store'
import { AgentPicker } from '../ThreadAgentBar'
import { WorkspaceIcon } from '../WorkspaceIcon'

/**
 * Where the map's message box sends: General or a channel, where the message router places
 * it, or a project, where it starts one of the user's own threads.
 */
export type MapDestination =
  | { kind: 'general' }
  | { kind: 'channel'; id: string }
  | { kind: 'project'; projectId: string }

const keyOf = (to: MapDestination) =>
  to.kind === 'general'
    ? 'general'
    : to.kind === 'channel'
      ? `channel:${to.id}`
      : `project:${to.projectId}`

type Choices = {
  general: boolean
  channels: Router[]
  /** The Workspace first, then the device's projects; empty while Threads are hidden. */
  projects: { id: string; project: Project | null }[]
}

function useChoices(): Choices {
  const hasGeneral = useViewedHasGeneral()
  const hidden = useThreadsHidden()
  const routers = useRouterStore((s) => s.routers)
  const projects = useAppStore((s) => s.projects)
  const channels = useMemo(() => (hasGeneral ? channelsOf(routers) : []), [hasGeneral, routers])
  const list = useMemo(
    () => [
      { id: WORKSPACE_ID, project: null },
      ...projects.map((project) => ({ id: project.id, project }))
    ],
    [projects]
  )
  // Without General a device has only threads, so projects stay even when hidden here.
  return { general: hasGeneral, channels, projects: hidden && hasGeneral ? [] : list }
}

/**
 * The destination the box starts on: the conversation Back returns to. A thread of the user's
 * own stands for its project, since the box starts new threads rather than writing into one.
 */
function useDefaultDestination(choices: Choices): MapDestination {
  const threadId = useAppStore((s) => s.threadId)
  const routerProjectId = useAppStore((s) => s.routerProjectId)
  const router = useRouterStore((s) => s.routers.find((r) => r.id === threadId))
  if (router?.channel && choices.channels.some((c) => c.id === router.id))
    return { kind: 'channel', id: router.id }
  const ownProject = threadHome(router ? router.projectId : routerProjectId)
  if (!choices.general || (router && isOwnThread(router) && choices.projects.length))
    return { kind: 'project', projectId: ownProject }
  return { kind: 'general' }
}

/** A choice still on offer; the default when it left (a channel archived, Threads hidden). */
function useDestination(picked: MapDestination | null): {
  to: MapDestination
  choices: Choices
} {
  const choices = useChoices()
  const fallback = useDefaultDestination(choices)
  const valid =
    picked &&
    (picked.kind === 'general'
      ? choices.general
      : picked.kind === 'channel'
        ? choices.channels.some((c) => c.id === picked.id)
        : choices.projects.some((p) => p.id === picked.projectId))
  return { to: valid ? picked : fallback, choices }
}

type Sent = { name: string; open: (() => void) | null }

/**
 * The map's message box, the same box as General's: files on the left, then where the
 * message goes; the agent and model on the right, then Send. A selected worker takes the
 * place of the destination, and the message goes straight to it.
 */
export function MapComposer({
  picked,
  onPick,
  target,
  targetRouter,
  onClearTarget
}: {
  /** The destination the user chose, here or by selecting a project; null follows Back. */
  picked: MapDestination | null
  onPick: (to: MapDestination) => void
  target: RouterWorker | null
  targetRouter: Router | undefined
  onClearTarget: () => void
}) {
  const { t } = useTranslation()
  const { to, choices } = useDestination(picked)
  const [sent, setSent] = useState<Sent | null>(null)
  useEffect(() => {
    if (!sent) return
    const timer = setTimeout(() => setSent(null), 4000)
    return () => clearTimeout(timer)
  }, [sent])
  const draftKey = target ? `map:worker:${target.id}` : `map:${keyOf(to)}`
  return (
    <div className="map-composer">
      {sent ? (
        <div className="map-sent" role="status">
          <CircleCheckIcon size={14} aria-hidden />
          <span>{t('map.sent', { name: sent.name })}</span>
          {sent.open ? (
            <button type="button" onClick={sent.open}>
              {t('map.sentOpen')}
            </button>
          ) : null}
        </div>
      ) : null}
      <MapDraft
        key={draftKey}
        draftKey={draftKey}
        to={to}
        choices={choices}
        onPick={onPick}
        target={target}
        targetRouter={targetRouter}
        onClearTarget={onClearTarget}
        onSent={setSent}
      />
    </div>
  )
}

function MapDraft({
  draftKey,
  to,
  choices,
  onPick,
  target,
  targetRouter,
  onClearTarget,
  onSent
}: {
  draftKey: string
  to: MapDestination
  choices: Choices
  onPick: (to: MapDestination) => void
  target: RouterWorker | null
  targetRouter: Router | undefined
  onClearTarget: () => void
  onSent: (sent: Sent) => void
}) {
  const { t } = useTranslation()
  const generalName = t('singleThread.conversation')
  const workspaceName = t('workspace.name')
  const inbox = useRouterStore((s) =>
    to.kind === 'general'
      ? s.routers.find(isMainInbox)
      : to.kind === 'channel'
        ? s.routers.find((r) => r.id === to.id)
        : undefined
  )
  const projectName =
    to.kind === 'project'
      ? to.projectId === WORKSPACE_ID
        ? workspaceName
        : (choices.projects.find((p) => p.id === to.projectId)?.project?.name ?? workspaceName)
      : null
  const name =
    to.kind === 'general'
      ? generalName
      : to.kind === 'channel'
        ? (inbox?.channel?.name ?? '')
        : (projectName ?? '')
  const attachments = useDraftAttachments(draftKey)
  /** The thread the first message went to, so "View" can open it. */
  const startedRef = useRef<string | null>(null)
  const draft = useRouterDraft({
    projectId: to.kind === 'project' && to.projectId !== WORKSPACE_ID ? to.projectId : null,
    router: target ? targetRouter : inbox,
    target,
    manual: !target && to.kind === 'project',
    attachments,
    draftKey,
    onThread: (threadId) => {
      startedRef.current = threadId
    },
    onSent: () => {
      if (target) return
      // `onThread` runs after `onSent`, so the thread a project's message started is read later.
      const open = () => {
        const app = useAppStore.getState()
        if (to.kind === 'general') app.showGeneral()
        else if (to.kind === 'channel') app.showThread(to.id)
        else if (startedRef.current) app.showThread(startedRef.current)
      }
      onSent({ name: to.kind === 'channel' ? `#${name}` : name, open })
    }
  })
  const remote = useViewingRemote()
  const picker = useRef<HTMLInputElement>(null)
  const { editor } = draft
  const placeholder = target
    ? t('router.promptWorker')
    : to.kind === 'general'
      ? t('singleThread.placeholder')
      : to.kind === 'channel'
        ? t('channels.placeholder', { name: inbox?.channel?.name ?? '' })
        : t('map.placeholderProject', { name: projectName ?? '' })
  const sendLabel = t(draft.addressed ? 'router.sendWorker' : 'singleThread.send')
  return (
    <>
      <MentionMenu
        options={draft.options}
        query={draft.query}
        highlight={draft.highlight}
        onPick={draft.pick}
      />
      <fieldset className="owlto-composer" aria-label={placeholder}>
        {target ? <DraftTarget worker={target} onClear={onClearTarget} /> : null}
        <DraftAttachmentChips attachments={attachments} />
        <DraftCards cards={draft.cards} onRemove={draft.removeCard} />
        <DraftInput
          editor={editor}
          empty={draft.empty}
          label={placeholder}
          placeholder={placeholder}
        />
        {attachments.error ? (
          <p className="worker-composer-error" role="alert">
            {attachments.error}
          </p>
        ) : null}
        <div className="owlto-composer-toolbar">
          {remote ? null : (
            <>
              <IconButton
                size="sm"
                className="inbox-composer-attach"
                label={t('workerComposer.attach')}
                tooltip={t('workerComposer.attach')}
                icon={<PlusIcon size={18} />}
                onClick={() => picker.current?.click()}
              />
              <input
                ref={picker}
                type="file"
                multiple
                hidden
                tabIndex={-1}
                onChange={(event) => {
                  attachments.add([...(event.target.files ?? [])])
                  // The same file can be picked again after it was removed.
                  event.target.value = ''
                  editor.commands.focus()
                }}
              />
            </>
          )}
          {target ? null : (
            <DestinationPicker to={to} name={name} choices={choices} onPick={onPick} />
          )}
          <div className="inbox-composer-tools">
            {remote || target ? null : <AgentPicker />}
            <IconButton
              variant="default"
              className="owlto-send"
              label={sendLabel}
              tooltip={sendLabel}
              icon={
                draft.sending || attachments.staging ? (
                  <LoaderIcon size={18} className="animate-spin" />
                ) : (
                  <ArrowUpIcon size={19} />
                )
              }
              disabled={!draft.canSend}
              onClick={() => void draft.submit()}
            />
          </div>
        </div>
      </fieldset>
    </>
  )
}

function DestinationPicker({
  to,
  name,
  choices,
  onPick
}: {
  to: MapDestination
  name: string
  choices: Choices
  onPick: (to: MapDestination) => void
}) {
  const { t } = useTranslation()
  const current = keyOf(to)
  const check = (next: MapDestination) =>
    keyOf(next) === current ? <CheckIcon size={14} className="map-destination-check" /> : null
  const icon =
    to.kind === 'project' ? (
      to.projectId === WORKSPACE_ID ? (
        <WorkspaceIcon />
      ) : (
        (() => {
          const project = choices.projects.find((p) => p.id === to.projectId)?.project
          return project ? <ProjectIcon project={project} /> : null
        })()
      )
    ) : (
      <HashtagIcon size={14} aria-hidden />
    )
  return (
    <Menu modal={false}>
      <MenuTrigger asChild>
        <button
          type="button"
          className="thread-agent-chip map-destination"
          aria-label={t('map.sendToChoose', { name })}
        >
          <span className="map-destination-to">{t('map.sendTo')}</span>
          {icon}
          <span className="map-destination-name">{name}</span>
          <ChevronDownIcon size={12} aria-hidden />
        </button>
      </MenuTrigger>
      <MenuContent align="start" side="top" className="map-destination-menu min-w-[220px]">
        {choices.general ? (
          <MenuItem onSelect={() => onPick({ kind: 'general' })}>
            <HashtagIcon size={15} />
            <span className="min-w-0 flex-1 truncate">{t('singleThread.conversation')}</span>
            {check({ kind: 'general' })}
          </MenuItem>
        ) : null}
        {choices.channels.length ? (
          <MenuGroup>
            <MenuLabel>{t('channels.title')}</MenuLabel>
            {choices.channels.map((channel) => (
              <MenuItem
                key={channel.id}
                onSelect={() => onPick({ kind: 'channel', id: channel.id })}
              >
                <HashtagIcon size={15} />
                <span className="min-w-0 flex-1 truncate">{channel.channel?.name}</span>
                {check({ kind: 'channel', id: channel.id })}
              </MenuItem>
            ))}
          </MenuGroup>
        ) : null}
        {choices.projects.length ? (
          <MenuGroup>
            <MenuLabel>{t('map.newThreadGroup')}</MenuLabel>
            {choices.projects.map(({ id, project }) => (
              <MenuItem key={id} onSelect={() => onPick({ kind: 'project', projectId: id })}>
                {project ? <ProjectIcon project={project} /> : <WorkspaceIcon />}
                <span className="min-w-0 flex-1 truncate">
                  {project ? project.name : t('workspace.name')}
                </span>
                {check({ kind: 'project', projectId: id })}
              </MenuItem>
            ))}
          </MenuGroup>
        ) : null}
      </MenuContent>
    </Menu>
  )
}
