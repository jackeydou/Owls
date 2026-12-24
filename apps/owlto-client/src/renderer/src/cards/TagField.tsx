import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCardsStore } from './store'
import { completeTag, tagCounts, tagSuggestions, typedTag } from './tags'

/**
 * The note's tag line. While a tag is typed it offers the tags other notes already use,
 * most used first, so a note joins an existing tag instead of starting a near-duplicate.
 * Arrows move, Enter or Tab takes the highlighted tag, Escape hides the list.
 */
export function TagField({
  cardId,
  value,
  taken,
  onChange
}: {
  /** This note, whose own half-typed tags (saved as you type) stay out of the list. */
  cardId: string
  value: string
  /** The tags already on the line, left out of the list. */
  taken: string[]
  onChange: (value: string) => void
}) {
  const { t } = useTranslation()
  const cards = useCardsStore((s) => s.cards)
  const counts = useMemo(
    () => tagCounts(cards.filter((card) => card.id !== cardId)),
    [cards, cardId]
  )
  const field = useRef<HTMLInputElement>(null)
  const [caret, setCaret] = useState<number | null>(null)
  const [active, setActive] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const range = caret === null ? null : typedTag(value, caret)
  const options =
    range && !dismissed
      ? tagSuggestions(
          range.query,
          counts,
          taken.filter((tag) => tag !== range.query)
        )
      : []
  const current = options[Math.min(active, options.length - 1)]
  const take = (tag: string) => {
    if (!range) return
    const next = completeTag(value, range, tag)
    onChange(next.text)
    setCaret(next.caret)
    setActive(0)
    requestAnimationFrame(() => field.current?.setSelectionRange(next.caret, next.caret))
  }
  const track = (input: HTMLInputElement) => setCaret(input.selectionStart)
  return (
    <span className="card-editor-tagline">
      <input
        ref={field}
        className="card-editor-tags"
        value={value}
        aria-label={t('cards.tagsLabel')}
        placeholder={t('cards.addTags')}
        role="combobox"
        aria-expanded={options.length > 0}
        aria-controls="card-editor-suggestions"
        aria-autocomplete="list"
        onChange={(event) => {
          onChange(event.target.value)
          setDismissed(false)
          setActive(0)
          track(event.target)
        }}
        onSelect={(event) => track(event.currentTarget)}
        onFocus={(event) => track(event.currentTarget)}
        onBlur={() => setCaret(null)}
        onKeyDown={(event) => {
          if (!options.length) return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            const step = event.key === 'ArrowDown' ? 1 : -1
            setActive((index) => (index + step + options.length) % options.length)
          } else if ((event.key === 'Enter' || event.key === 'Tab') && current) {
            event.preventDefault()
            take(current.tag)
          } else if (event.key === 'Escape') {
            event.stopPropagation()
            setDismissed(true)
          }
        }}
      />
      {options.length ? (
        <div
          id="card-editor-suggestions"
          role="listbox"
          aria-label={t('cards.tagSuggestions')}
          className="card-editor-suggestions"
        >
          {options.map((option) => (
            <div
              key={option.tag}
              role="option"
              tabIndex={-1}
              aria-selected={option === current}
              // Keeps focus in the field, so the caret and the list stay.
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => take(option.tag)}
              onKeyDown={() => undefined}
            >
              <span>#{option.tag}</span>
              <small>{option.notes}</small>
            </div>
          ))}
        </div>
      ) : null}
    </span>
  )
}
