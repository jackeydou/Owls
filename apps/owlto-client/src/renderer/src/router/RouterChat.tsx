import type { Router } from '@owlto/sdk/shared/app'
import { ActionIconButton } from '@renderer/components/ui/action-button'
import { MoonZIcon } from '@renderer/components/ui/icons'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'
import { useDreamingStore, useDreamLocked } from '../memory/dreaming'
import { useViewingRemote } from '../remote/viewing'
import { threadTitle, useThreadTitle } from './activity'
import { useCurrentChannel } from './Channels'
import { useDraftAttachments } from './DraftAttachments'
import { threadDraftKey } from './drafts'
import { FileDropOverlay, useFileDrop } from './FileDrop'
import { MergedChat } from './MergedChat'
import { RequestTray } from './RequestTray'
import { RouterSetupNotice, RouterStarting, useRouterSetup, useStartingAgent } from './RouterSetup'
import { RouterTimeline } from './RouterTimeline'
import { useViewedSingleThread } from './single-thread'
import { useRouterStore } from './store'
import { ThreadBar } from './ThreadAgentBar'
import { ThreadEditor } from './ThreadEditor'
import { ThreadTitleEditor } from './ThreadTitleEditor'

/** The manual Dreaming experiment: sorts this thread into memory now. */
function DreamButton({ router }: { router: Router }) {
  const { t } = useTranslation()
  const enabled = useAppStore(
    (s) => s.settings.experiments.manualDreaming && s.settings.memory.learn
  )
  const dreamThread = useDreamingStore((s) => s.dreamThread)
  const locked = useDreamLocked(router.id)
  const busy = useDreamingStore((s) => s.lockedThreadId !== null && !locked)
  if (!enabled) return null
  const label = t(router.status === 'running' ? 'thread.dreamBusy' : 'thread.dreamNow')
  return (
    <ActionIconButton
      className="router-dream-button"
      label={label}
      tooltip={label}
      tooltipSide="bottom"
      icon={<MoonZIcon size={18} />}
      pending={locked}
      disabled={router.status === 'running' || busy}
      doneLabel={t('thread.dreamDone')}
      onAction={() => dreamThread(router.id)}
    />
  )
}
/**
 * The home screen: the device's one conversation when it runs in single-thread mode, else one
 * thread. It follows the device the window shows, not this Mac's own mode.
 */
export function RouterChat() {
  const single = useViewedSingleThread()
  const channel = useCurrentChannel()
  if (!single) return <ThreadChat />
  // Each channel keeps its own list, scroll, and draft.
  return <MergedChat key={channel?.id ?? 'main'} channel={channel} />
}

/** One thread with its Router, or a new thread's first line. */
function ThreadChat() {
  const threadId = useAppStore((s) => s.threadId)
  const handDrawn = useAppStore((s) => s.settings.skin === 'doodle')
  const loadItems = useRouterStore((s) => s.loadItems)
  const router = useRouterStore((s) => s.routers.find((r) => r.id === threadId))
  const projectName = useAppStore((s) => s.projects.find((p) => p.id === router?.projectId)?.name)
  const { t } = useTranslation()
  const untitled = useThreadTitle()
  const setup = useRouterSetup(router)
  const showWelcome = handDrawn && !router
  const locked = useDreamLocked(router?.id)
  // Agents connect as the app starts, so a working setup must not flash a setup notice.
  const starting = useStartingAgent(setup)
  const [renaming, setRenaming] = useState(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: closes the field when the thread changes.
  useEffect(() => setRenaming(false), [threadId])
  useEffect(() => {
    if (threadId) void loadItems(threadId)
  }, [threadId, loadItems])
  // Each thread keeps its own unsent draft, files included, as does the new thread's line.
  const draftKey = threadDraftKey(router?.id)
  const attachments = useDraftAttachments(draftKey)
  // Files stay on this Mac, and a thread in Dreaming takes no input.
  const remote = useViewingRemote()
  const drop = useFileDrop(remote || locked ? null : attachments.add)
  return (
    <main className="owlto-chat router-chat" {...drop.handlers}>
      {drop.over ? <FileDropOverlay /> : null}
      <header className="owlto-topbar router-topbar">
        {router ? (
          <div className="router-thread-heading">
            {renaming ? (
              <ThreadTitleEditor thread={router} onClose={() => setRenaming(false)} />
            ) : (
              // Double-clicking the name renames the thread in place.
              <strong onDoubleClick={() => setRenaming(true)}>
                {threadTitle(router, untitled)}
              </strong>
            )}
            {projectName ? <span>{projectName}</span> : null}
            {router.archivedAt ? <span>{t('archives.archived')}</span> : null}
          </div>
        ) : null}
        {router ? <DreamButton router={router} /> : null}
      </header>
      <div className="owlto-conversation-column">
        <RouterTimeline
          router={router}
          editor={
            // A thread the user sent to Dreaming takes no input until the run ends.
            <div className="router-editor-lock" inert={locked}>
              {showWelcome ? (
                <div className="router-welcome">
                  {!setup && !starting ? <h1>{t('thread.welcome')}</h1> : null}
                </div>
              ) : null}
              {starting ? (
                <RouterStarting agent={starting} />
              ) : setup ? (
                <RouterSetupNotice need={setup} />
              ) : null}
              {router ? <RequestTray routerId={router.id} /> : null}
              <ThreadEditor
                key={draftKey}
                showSendWhenEmpty={showWelcome}
                draftKey={draftKey}
                router={router}
                attachments={attachments}
              />
            </div>
          }
        />
        <ThreadBar router={router} />
      </div>
    </main>
  )
}
