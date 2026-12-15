import type { CardRemoveRefusal, CardRemoveResult } from '@owlto/sdk/shared/cards'

/** How the last try stopped: how many notes it moved to the Trash first, and why it stopped. */
export type DeleteNotice = {
  trashed: number
  reason: CardRemoveRefusal | 'failed' | 'unrecorded'
  /** How many notes the reason is about. */
  count: number
  /** The system's reason when a file could not move, such as EACCES. */
  code: string | null
}

/**
 * A delete waiting for the user to confirm, or running, or its final result. `cardIds` is
 * the set the user is confirming; it only shrinks with a notice, so the dialog never
 * deletes a set it did not show. An empty set with something to say is a result with
 * nothing left to try: the dialog shows it until the user closes it.
 */
export type Deleting = {
  cardIds: string[]
  pending: boolean
  /** How the last try stopped. A refresh never replaces it: it is what already happened. */
  notice: DeleteNotice | null
  /** Notes dropped from the set since the last try because they left the library. */
  gone: number
}

/** A delete the user is asked to confirm. */
export function askDeleting(cardIds: string[]): Deleting {
  return { cardIds: [...cardIds], pending: false, notice: null, gone: 0 }
}

/** The same set, sent to main: what the last try said no longer applies. */
export function runDeleting(deleting: Deleting): Deleting {
  return { cardIds: deleting.cardIds, pending: true, notice: null, gone: 0 }
}

/**
 * Drops notes that left the library from a delete waiting to be confirmed, and counts
 * them. The last try's notice stays as it was.
 */
export function pruneDeleting(deleting: Deleting | null, live: Set<string>): Deleting | null {
  if (!deleting || deleting.pending) return deleting
  const left = deleting.cardIds.filter((id) => live.has(id))
  if (left.length === deleting.cardIds.length) return deleting
  return { ...deleting, cardIds: left, gone: deleting.gone + deleting.cardIds.length - left.length }
}

/**
 * The dialog after main's reply to deleting `cardIds`: closed when every note went;
 * otherwise what is left to try, or, with nothing left, how the delete ended.
 */
export function settleDeleting(cardIds: string[], result: CardRemoveResult): Deleting | null {
  const gone = new Set(result.trashed)
  const { stopped } = result
  if (!stopped) return null
  // Notes already gone leave the set; a note that stopped the delete for another reason
  // stays, with the untried ones, for the user to confirm again.
  const dropped = new Set(stopped.reason === 'missing' ? stopped.cardIds : [])
  const left = cardIds.filter((id) => !gone.has(id) && !dropped.has(id))
  const notice: DeleteNotice = {
    trashed: gone.size,
    reason: stopped.reason,
    count: stopped.cardIds.length,
    code: stopped.reason === 'failed' ? stopped.code : null
  }
  return { cardIds: left, pending: false, notice, gone: 0 }
}

/** One sentence of the dialog's notice: an i18n key and its values. */
export type NoticePart = { key: string; count?: number; code?: string }

const REASON_KEYS: Record<CardRemoveRefusal | 'unrecorded', string> = {
  missing: 'cards.deleteGone',
  not_downloaded: 'cards.deleteNotDownloaded',
  changed: 'cards.deleteChanged',
  unrecorded: 'cards.deleteUnrecorded'
}

/**
 * What the dialog says, in order: notes the last try moved, what stopped it, notes that
 * left the library since, and what is left. Notes gone before and after a refusal for
 * gone notes are counted together.
 */
export function noticeParts(deleting: Deleting): NoticePart[] {
  const { notice, gone } = deleting
  if (!notice && !gone) return []
  const left = deleting.cardIds.length
  const trashed = notice?.trashed ?? 0
  const parts: NoticePart[] = []
  if (trashed) parts.push({ key: 'cards.deleteMoved', count: trashed })
  if (notice?.reason === 'failed')
    parts.push(
      notice.code
        ? { key: 'cards.deleteFailedCode', code: notice.code }
        : { key: 'cards.deleteFailed' }
    )
  else if (notice && notice.reason !== 'missing')
    parts.push({ key: REASON_KEYS[notice.reason], count: notice.count })
  const missing = (notice?.reason === 'missing' ? notice.count : 0) + gone
  if (missing) parts.push({ key: REASON_KEYS.missing, count: missing })
  if (left) parts.push({ key: trashed ? 'cards.deleteLeft' : 'cards.deleteNothing', count: left })
  else if (!trashed) parts.push({ key: 'cards.deleteNothingDone' })
  return parts
}

/** True when nothing is left to try and the dialog only shows how the delete ended. */
export function deleteEnded(deleting: Deleting): boolean {
  return deleting.cardIds.length === 0 && (deleting.notice !== null || deleting.gone > 0)
}
