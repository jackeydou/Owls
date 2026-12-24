import type { Card } from '@owlto/sdk/shared/cards'
import { titleKey } from '@owlto/sdk/shared/note-links'
import { CardsIcon, SearchIcon } from '@renderer/components/ui/icons'
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useCardsStore } from '../store'
import type { PickerKeys } from './note-link-widget'

/** Where the `[[` sits on screen, and what was typed after it. */
export type OpenPicker = { query: string; x: number; y: number; top: number }

/** Most notes the picker lists; typing narrows them. */
const PICKER_LIMIT = 8
const GAP = 4

/** Notes whose title holds every word typed, titles that start with it first, then newest. */
export function pickerNotes(cards: readonly Card[], query: string, exclude: string | null): Card[] {
  const words = titleKey(query).split(' ').filter(Boolean)
  const start = titleKey(query)
  return cards
    .filter((card) => card.id !== exclude)
    .filter((card) => {
      const title = titleKey(card.title)
      return words.every((word) => title.includes(word))
    })
    .sort((a, b) => {
      const aStarts = start !== '' && titleKey(a.title).startsWith(start)
      const bStarts = start !== '' && titleKey(b.title).startsWith(start)
      if (aStarts !== bStarts) return aStarts ? -1 : 1
      return b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id)
    })
    .slice(0, PICKER_LIMIT)
}

/**
 * The list `[[` opens in the note editor: notes to link, filtered by what follows `[[`.
 * The caret stays in the editor, which hands this list the arrow keys, Enter, and Tab.
 */
export function NoteLinkPicker({
  picker,
  exclude,
  keys,
  onPick
}: {
  picker: OpenPicker
  exclude: string | null
  keys: RefObject<PickerKeys>
  onPick: (note: Card) => void
}) {
  const { t } = useTranslation()
  const cards = useCardsStore((s) => s.cards)
  const notes = pickerNotes(cards, picker.query, exclude)
  const [highlight, setHighlight] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const [above, setAbove] = useState(false)
  // A new query starts at the top of the list.
  // biome-ignore lint/correctness/useExhaustiveDependencies: resets on each new query.
  useEffect(() => setHighlight(0), [picker.query])
  const current = notes[Math.min(highlight, notes.length - 1)]
  keys.current = (key) => {
    if (key === 'pick') {
      if (!current) return false
      onPick(current)
      return true
    }
    if (!notes.length) return true
    const step = key === 'down' ? 1 : -1
    setHighlight((i) => (Math.min(i, notes.length - 1) + step + notes.length) % notes.length)
    return true
  }
  useEffect(
    () => () => {
      keys.current = () => false
    },
    [keys]
  )
  // Opens under the `[[`, or above it when there is no room below.
  // biome-ignore lint/correctness/useExhaustiveDependencies: measures again as the list grows or shrinks.
  useLayoutEffect(() => {
    const height = box.current?.offsetHeight ?? 0
    setAbove(picker.y + GAP + height > window.innerHeight - 8 && picker.top - GAP - height > 8)
  }, [picker.y, picker.top, notes.length])
  // Arrow keys move the highlight from the editor, so the list follows it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs after each highlight move.
  useEffect(() => {
    box.current
      ?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' })
  }, [highlight])
  return createPortal(
    <div
      ref={box}
      className="router-mentions note-link-picker"
      style={{
        left: Math.max(8, Math.min(picker.x, window.innerWidth - 328)),
        top: above ? undefined : picker.y + GAP,
        bottom: above ? window.innerHeight - picker.top + GAP : undefined
      }}
    >
      <div className={`router-mentions-search${picker.query ? '' : ' empty'}`} aria-hidden="true">
        <SearchIcon size={14} />
        <span>{picker.query || t('cards.linkPicker')}</span>
      </div>
      {!notes.length ? (
        <p className="router-mentions-none" role="status">
          {t('cards.linkPickerEmpty')}
        </p>
      ) : null}
      <div
        className="router-mentions-list"
        role="listbox"
        aria-label={t('cards.linkPicker')}
        hidden={!notes.length}
      >
        {notes.map((note) => (
          <button
            type="button"
            role="option"
            aria-selected={note === current}
            key={note.id}
            onPointerDown={(event) => {
              // Keeps focus and the caret in the editor.
              event.preventDefault()
              onPick(note)
            }}
          >
            <CardsIcon size={15} className="router-mention-card" />
            <span>{note.title}</span>
          </button>
        ))}
      </div>
    </div>,
    document.body
  )
}
