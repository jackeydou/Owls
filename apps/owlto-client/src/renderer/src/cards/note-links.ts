import type { Card } from '@owlto/sdk/shared/cards'
import { findByTitle } from '@owlto/sdk/shared/note-links'
import { useAppStore } from '../app/store'
import { useCardsStore } from './store'

/** What a link in a note or a message points at: a note id, or a `[[Title]]`. */
export type NoteLinkTarget = { id: string } | { title: string }

/** The live note a link points at, or null when it is gone. */
export function resolveNoteLink(cards: readonly Card[], target: NoteLinkTarget): Card | null {
  if ('id' in target) return cards.find((card) => card.id === target.id) ?? null
  return findByTitle(cards, target.title)
}

/**
 * Opens the note a link points at in the right sidebar, keeping the note open now to come
 * back to. False when the note is gone or Notes is off, so the click does nothing.
 */
export function openNoteLink(target: NoteLinkTarget): boolean {
  if (!useAppStore.getState().settings.features.notes) return false
  const cards = useCardsStore.getState()
  const card = resolveNoteLink(cards.cards, target)
  if (!card) return false
  cards.followLink(card.id)
  return true
}
