import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import { LoaderIcon, PlusIcon, TrashIcon } from '@renderer/components/ui/icons'
import { Select } from '@renderer/components/ui/select'
import { useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CARD_REMOVE_LIMIT, CARD_TITLE_LIMIT, type CardRemoveRefusal } from '../../../shared/cards'
import { useAppStore } from '../app/store'
import { byRecent, threadTitle, useThreadTitle } from '../router/activity'
import { useRouterStore } from '../router/store'
import { parseTags } from './CardEditor'
import { type Capturing, type DeleteNotice, type Deleting, useCardsStore } from './store'

const NEW_THREAD = 'new'
const TARGET_LIMIT = 8
const PREVIEW_LIMIT = 600

/** Saves a thread message or worker result as a card. */
export function CaptureDialog() {
  const capturing = useCardsStore((s) => s.capturing)
  return capturing ? <CaptureForm capturing={capturing} /> : null
}
function CaptureForm({ capturing }: { capturing: Capturing }) {
  const { t } = useTranslation()
  const { capture, cancelCapture } = useCardsStore()
  const error = useCardsStore((s) => s.error)
  const projects = useAppStore((s) => s.projects)
  const [title, setTitle] = useState(capturing.title)
  const [tags, setTags] = useState('')
  const [projectId, setProjectId] = useState(capturing.projectId)
  const [saving, setSaving] = useState(false)
  const projectField = useId()
  async function submit() {
    if (!title.trim() || saving) return
    setSaving(true)
    await capture({ title, tags: parseTags(tags), projectId })
    setSaving(false)
  }
  const preview =
    capturing.preview.length > PREVIEW_LIMIT
      ? `${capturing.preview.slice(0, PREVIEW_LIMIT)}…`
      : capturing.preview
  return (
    <Dialog className="cards-dialog" aria-label={t('cards.captureTitle')} onClose={cancelCapture}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <h2>{t('cards.captureTitle')}</h2>
        <blockquote>{preview}</blockquote>
        <label>
          <span>{t('cards.titleLabel')}</span>
          <input
            value={title}
            maxLength={CARD_TITLE_LIMIT}
            autoFocus
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label>
          <span>{t('cards.tagsLabel')}</span>
          <input
            value={tags}
            placeholder={t('cards.tagsPlaceholder')}
            onChange={(event) => setTags(event.target.value)}
          />
        </label>
        <label htmlFor={projectField}>
          <span>{t('cards.project')}</span>
          <Select
            id={projectField}
            value={projectId ?? ''}
            onChange={(event) => setProjectId(event.target.value || null)}
          >
            <option value="">{t('cards.noProject')}</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </Select>
        </label>
        <p className="cards-dialog-note">{t('cards.captureNote')}</p>
        {error ? <p className="cards-dialog-error">{t('cards.captureFailed')}</p> : null}
        <footer>
          <Button type="button" size="sm" variant="ghost" onClick={cancelCapture}>
            {t('cards.cancel')}
          </Button>
          <Button type="submit" size="sm" disabled={!title.trim() || saving}>
            {saving ? <LoaderIcon size={14} className="animate-spin" /> : null}
            {t('cards.save')}
          </Button>
        </footer>
      </form>
    </Dialog>
  )
}

/** Picks the thread the selected cards go to; its draft then starts with them. */
export function SendCardsDialog() {
  const choosing = useCardsStore((s) => s.choosingTarget)
  return choosing ? <SendCardsForm /> : null
}
function SendCardsForm() {
  const { t } = useTranslation()
  const count = useCardsStore((s) => s.selected.length)
  const { chooseTarget, takeSelected, setPending } = useCardsStore()
  const routers = useRouterStore((s) => s.routers)
  const projects = useAppStore((s) => s.projects)
  const routerProjectId = useAppStore((s) => s.routerProjectId)
  const { showThread, newThread } = useAppStore()
  const untitled = useThreadTitle()
  const [target, setTarget] = useState(NEW_THREAD)
  const [projectId, setProjectId] = useState<string | null>(routerProjectId)
  const threads = useMemo(
    () =>
      routers
        .filter((r) => r.itemCount && !r.archivedAt)
        .sort(byRecent)
        .slice(0, TARGET_LIMIT),
    [routers]
  )
  function submit() {
    setPending(takeSelected())
    if (target === NEW_THREAD) newThread(projectId ?? undefined)
    else showThread(target)
  }
  return (
    <Dialog
      className="cards-dialog router-forward"
      aria-label={t('cards.sendTitle', { count })}
      onClose={() => chooseTarget(false)}
    >
      <h2>{t('cards.sendTitle', { count })}</h2>
      <p className="cards-dialog-note">{t('cards.sendNote')}</p>
      <fieldset>
        <legend>{t('forward.to')}</legend>
        <label>
          <input
            type="radio"
            name="cards-target"
            checked={target === NEW_THREAD}
            onChange={() => setTarget(NEW_THREAD)}
          />
          <PlusIcon size={15} aria-hidden />
          <span>{t('thread.new')}</span>
        </label>
        {target === NEW_THREAD && projects.length ? (
          <Select
            aria-label={t('thread.project')}
            value={projectId ?? ''}
            onChange={(event) => setProjectId(event.target.value || null)}
          >
            <option value="">{t('thread.noProject')}</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </Select>
        ) : null}
        {threads.map((thread) => (
          <label key={thread.id}>
            <input
              type="radio"
              name="cards-target"
              checked={target === thread.id}
              onChange={() => setTarget(thread.id)}
            />
            <span>{threadTitle(thread, untitled)}</span>
          </label>
        ))}
      </fieldset>
      <footer>
        <Button size="sm" variant="ghost" onClick={() => chooseTarget(false)}>
          {t('cards.cancel')}
        </Button>
        <Button size="sm" onClick={submit}>
          {t('cards.sendConfirm')}
        </Button>
      </footer>
    </Dialog>
  )
}

/** A system error code, such as EACCES, that main passes on when a note file cannot be deleted. */
const SYSTEM_CODE = /^E[A-Z]+$/
const NOTICE_KEYS: Record<CardRemoveRefusal, string> = {
  missing: 'cards.deleteGone',
  not_downloaded: 'cards.deleteNotDownloaded',
  changed: 'cards.deleteChanged'
}

/** What the last try did, in order: notes it moved, what stopped it, and what is left. */
function useNoticeText(notice: DeleteNotice, left: number): string {
  const { t } = useTranslation()
  const reason =
    notice.reason === 'failed'
      ? notice.code
        ? t('cards.deleteFailedCode', { code: notice.code })
        : t('cards.deleteFailed')
      : notice.reason === 'unrecorded'
        ? t('cards.deleteUnrecorded', { count: notice.count })
        : t(NOTICE_KEYS[notice.reason], { count: notice.count })
  const rest = left
    ? t(notice.trashed ? 'cards.deleteLeft' : 'cards.deleteNothing', { count: left })
    : notice.trashed
      ? null
      : t('cards.deleteNothingDone')
  return [notice.trashed ? t('cards.deleteMoved', { count: notice.trashed }) : null, reason, rest]
    .filter(Boolean)
    .join(' ')
}

/** Asks before notes are deleted: their files go, and so do their places on boards. */
export function DeleteCardsDialog() {
  const deleting = useCardsStore((s) => s.deleting)
  return deleting ? <DeleteCardsForm deleting={deleting} /> : null
}
function DeleteCardsForm({ deleting }: { deleting: Deleting }) {
  const { t } = useTranslation()
  const allCards = useCardsStore((s) => s.cards)
  const error = useCardsStore((s) => s.error)
  const { remove, cancelDelete } = useCardsStore()
  const titleId = useId()
  const { cardIds, pending, notice } = deleting
  const count = cardIds.length
  // Nothing is left to try: the dialog only shows how the delete ended.
  const ended = count === 0 && notice !== null
  const only = count === 1 ? allCards.find((card) => card.id === cardIds[0]) : undefined
  const tooMany = count > CARD_REMOVE_LIMIT
  const noticeText = useNoticeText(
    notice ?? { trashed: 0, reason: 'failed', count: 0, code: null },
    count
  )
  const problem = tooMany
    ? t('cards.deleteTooMany', { limit: CARD_REMOVE_LIMIT })
    : notice
      ? noticeText
      : error
        ? error.code === 'native_error' && SYSTEM_CODE.test(error.message ?? '')
          ? t('cards.deleteErrorCode', { code: error.message })
          : t('cards.deleteError')
        : null
  return (
    // While the delete runs, Escape and Cancel wait for it: the files may already be moving.
    <Dialog className="cards-dialog" aria-labelledby={titleId} onClose={cancelDelete}>
      <h2 id={titleId}>
        {ended
          ? t('cards.deleteEnded')
          : only
            ? t('cards.deleteTitleOne', { title: only.title })
            : t('cards.deleteTitle', { count })}
      </h2>
      {ended ? null : <p className="cards-dialog-note">{t('cards.deleteBody', { count })}</p>}
      {problem ? (
        <p className="cards-dialog-error" role="alert">
          {problem}
        </p>
      ) : null}
      {ended ? (
        <footer>
          <Button size="sm" onClick={cancelDelete}>
            {t('cards.deleteDone')}
          </Button>
        </footer>
      ) : (
        <footer>
          <Button size="sm" variant="ghost" disabled={pending} onClick={cancelDelete}>
            {t('cards.cancel')}
          </Button>
          <Button
            size="sm"
            variant="destructive"
            pending={pending}
            disabled={tooMany}
            // Success closes the dialog and the notes leave the list; anything else shows above.
            onClick={() => void remove()}
          >
            <TrashIcon size={14} />
            {t('cards.deleteConfirm', { count })}
          </Button>
        </footer>
      )}
    </Dialog>
  )
}
