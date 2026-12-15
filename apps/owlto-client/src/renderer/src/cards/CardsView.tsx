import type { Card } from '@owlto/sdk/shared/cards'
import { IconButton } from '@renderer/components/ui/icon-button'
import { LoaderIcon, XIcon } from '@renderer/components/ui/icons'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { failureMessage } from '../app/failures'
import { useMinuteClock, useRelativeTime } from '../app/relative-time'
import { useAppStore } from '../app/store'
import { BoardCanvas } from './BoardCanvas'
import { DeleteCardsDialog } from './CardDialogs'
import { CardsBar } from './CardsBar'
import { CardTile } from './CardTile'
import { useFilteredCards } from './filter'
import { groupByAge } from './list-groups'
import { useCardsStore } from './store'
import './cards.css'

const byUpdated = (a: Card, b: Card) =>
  b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id)

/** The user's tags as chips over the list: one click filters, a second click clears. */
function TagChips() {
  const { t } = useTranslation()
  const cards = useCardsStore((s) => s.cards)
  const tag = useCardsStore((s) => s.filter.tag)
  const setFilter = useCardsStore((s) => s.setFilter)
  const tags = useMemo(() => {
    const counts = new Map<string, number>()
    for (const card of cards)
      for (const name of card.tags) counts.set(name, (counts.get(name) ?? 0) + 1)
    return [...counts].sort(([a], [b]) => a.localeCompare(b))
  }, [cards])
  if (!tags.length) return null
  return (
    <div className="cards-tags" role="toolbar" aria-label={t('cards.tags')}>
      <button type="button" aria-pressed={tag === null} onClick={() => setFilter({ tag: null })}>
        {t('cards.allTags')}
        <small>{cards.length}</small>
      </button>
      {tags.map(([name, count]) => (
        <button
          key={name}
          type="button"
          aria-pressed={tag === name}
          onClick={() => setFilter({ tag: tag === name ? null : name })}
        >
          #{name}
          <small>{count}</small>
        </button>
      ))}
    </div>
  )
}

function CardList() {
  const { t } = useTranslation()
  const status = useCardsStore((s) => s.status)
  const total = useCardsStore((s) => s.cards.length)
  const cards = useFilteredCards()
  const selected = useCardsStore((s) => s.selected)
  const openCardId = useCardsStore((s) => s.openCardId)
  const { toggleSelected, openCard } = useCardsStore()
  const layout = useAppStore((s) => s.settings.layout.notesView)
  const now = useMinuteClock()
  const relative = useRelativeTime()
  const groups = useMemo(() => groupByAge([...cards].sort(byUpdated), now), [cards, now])
  if (status === 'loading' || status === 'idle')
    return (
      <p className="cards-empty">
        <LoaderIcon size={16} className="animate-spin" />
        {t('cards.loading')}
      </p>
    )
  if (!total) return <p className="cards-empty">{t('cards.emptyLibrary')}</p>
  return (
    <div className="cards-scroll">
      <TagChips />
      {cards.length ? (
        groups.map((group) => (
          <section
            key={group.age}
            className="cards-section"
            aria-labelledby={`cards-age-${group.age}`}
          >
            <h3 id={`cards-age-${group.age}`}>{t(`cards.age.${group.age}`)}</h3>
            <ul className="cards-grid" data-layout={layout}>
              {group.cards.map((card) => (
                <li key={card.id}>
                  <CardTile
                    card={card}
                    layout={layout}
                    selected={selected.includes(card.id)}
                    open={openCardId === card.id}
                    time={relative(card.updatedAt, now)}
                    onToggle={() => toggleSelected(card.id)}
                    onOpen={() => openCard(card.id)}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))
      ) : (
        <p className="cards-empty">{t('cards.noMatch')}</p>
      )}
    </div>
  )
}

function CardsError() {
  const { t } = useTranslation()
  // The delete dialog shows its own failure.
  const error = useCardsStore((s) => (s.deleting ? null : s.error))
  const clearError = useCardsStore((s) => s.clearError)
  if (!error) return null
  return (
    <div className="cards-error" role="alert">
      <span>{failureMessage(error)}</span>
      <IconButton
        size="sm"
        label={t('dismissError')}
        icon={<XIcon size={14} />}
        onClick={clearError}
      />
    </div>
  )
}

/** The notes library: the notes or a board. An open note shows in the right sidebar. */
export function CardsView() {
  const boardId = useCardsStore((s) => s.boardId)
  return (
    <main className="cards-view">
      <section className="cards-main">
        <CardsBar />
        <CardsError />
        {boardId ? <BoardCanvas key={boardId} boardId={boardId} /> : <CardList />}
      </section>
      <DeleteCardsDialog />
    </main>
  )
}
