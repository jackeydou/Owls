import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Failure } from '../../../shared/app'
import { ASC_REPLY_LIMIT, type AscOverview, type AscReview } from '../../../shared/app-store'
import { useMinuteClock, useRelativeTime } from '../app/relative-time'
import { ErrorLine, Section } from './parts'
import { appStoreActions, appStoreFailure } from './store'

/** Focuses a field when it appears, without the autoFocus attribute. */
const focusOnMount = (node: HTMLTextAreaElement | null) => node?.focus()

function Stars({ rating }: { rating: number }) {
  const { t } = useTranslation()
  return (
    <span className="asc-stars" role="img" aria-label={t('appStore.stars', { count: rating })}>
      {'★'.repeat(rating)}
      <span>{'★'.repeat(5 - rating)}</span>
    </span>
  )
}

function ReviewItem({
  projectId,
  review,
  onNotice
}: {
  projectId: string
  review: AscReview
  onNotice: (text: string) => void
}) {
  const { t } = useTranslation()
  const now = useMinuteClock()
  const relative = useRelativeTime()
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  async function post() {
    if (draft === null) return
    setFailure(null)
    try {
      await appStoreActions.reply({ projectId, reviewId: review.id, body: draft })
    } catch (error) {
      setFailure(appStoreFailure(error))
      throw error
    }
    setConfirming(false)
    setDraft(null)
    onNotice(t('appStore.replied'))
  }
  return (
    <li className="asc-review">
      <div className="asc-review-head">
        <Stars rating={review.rating} />
        <strong>{review.title}</strong>
        <small>
          {[review.territory, relative(review.createdAt, now)].filter(Boolean).join(' · ')}
        </small>
      </div>
      {review.body ? <p>{review.body}</p> : null}
      {review.response ? (
        <blockquote>
          <span>
            {t('appStore.yourReply')}
            {review.response.pending ? ` · ${t('appStore.replyPending')}` : ''}
          </span>
          {review.response.body}
        </blockquote>
      ) : null}
      {draft === null ? (
        <Button
          size="sm"
          variant="ghost"
          className="asc-reply-button"
          onClick={() => setDraft(review.response?.body ?? '')}
        >
          {t(review.response ? 'appStore.editReply' : 'appStore.reply')}
        </Button>
      ) : (
        <div className="asc-reply">
          <textarea
            className="asc-textarea"
            rows={3}
            ref={focusOnMount}
            aria-label={t('appStore.replyPlaceholder')}
            placeholder={t('appStore.replyPlaceholder')}
            maxLength={ASC_REPLY_LIMIT}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <footer>
            <Button size="sm" variant="outline" onClick={() => setDraft(null)}>
              {t('appStore.cancel')}
            </Button>
            <Button size="sm" disabled={!draft.trim()} onClick={() => setConfirming(true)}>
              {t('appStore.postReply')}
            </Button>
          </footer>
        </div>
      )}
      {confirming ? (
        <Dialog
          className="asc-dialog"
          aria-labelledby={`${id}-title`}
          onClose={() => setConfirming(false)}
        >
          <h2 id={`${id}-title`}>{t('appStore.confirmReply')}</h2>
          <p>{t('appStore.confirmReplyBody')}</p>
          <blockquote className="asc-quote">{draft}</blockquote>
          {failure ? <ErrorLine failure={failure} /> : null}
          <footer>
            <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
              {t('appStore.cancel')}
            </Button>
            <ActionButton size="sm" onAction={post}>
              {t('appStore.postReply')}
            </ActionButton>
          </footer>
        </Dialog>
      ) : null}
    </li>
  )
}

type ReviewFilter = 'all' | 'low' | 'unanswered'

export function Reviews({
  overview,
  onNotice
}: {
  overview: AscOverview
  onNotice: (text: string) => void
}) {
  const { t } = useTranslation()
  const [filter, setFilter] = useState<ReviewFilter>('all')
  const shown = overview.reviews.filter((review) =>
    filter === 'low' ? review.rating <= 2 : filter === 'unanswered' ? !review.response : true
  )
  const average = overview.reviews.length
    ? overview.reviews.reduce((sum, review) => sum + review.rating, 0) / overview.reviews.length
    : null
  return (
    <Section
      title={t('appStore.reviews')}
      meta={average === null ? undefined : `${average.toFixed(1)} ★`}
    >
      <fieldset className="asc-chips asc-filters" aria-label={t('appStore.reviews')}>
        {(['all', 'low', 'unanswered'] as const).map((value) => (
          <button
            key={value}
            type="button"
            className="asc-chip"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {t(`appStore.filter.${value}`)}
          </button>
        ))}
      </fieldset>
      {shown.length ? (
        <ul className="asc-reviews">
          {shown.map((review) => (
            <ReviewItem
              key={review.id}
              projectId={overview.projectId}
              review={review}
              onNotice={onNotice}
            />
          ))}
        </ul>
      ) : (
        <p className="asc-empty">{t('appStore.noReviews')}</p>
      )}
    </Section>
  )
}
