import type { Card } from '@owlto/sdk/shared/cards'

/**
 * A note's body as plain text for list previews: Markdown marks are dropped, and line breaks
 * stay (one per line, no blank lines) unless `oneLine` is set.
 */
export function plainExcerpt(body: string, limit = 280, oneLine = false): string {
  const text = body
    .replace(/```[^\n]*\n?/g, '\n')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)]|- \[[ xX]\])\s+/gm, '')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|\s)[*_]([^*_\s][^*_]*)[*_](?=\s|$|[.,;:!?，。])/g, '$1$2')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, oneLine ? ' ' : '\n')
    .trim()
  return text.length > limit ? `${text.slice(0, limit)}…` : text
}

/** How long ago a note changed, as the list's section headings group it. */
export type CardAge = 'today' | 'week' | 'month' | 'earlier'
export const cardAges: readonly CardAge[] = ['today', 'week', 'month', 'earlier']

const DAY = 24 * 60 * 60 * 1000

/** Which section a note falls in; "today" starts at local midnight. */
export function cardAge(updatedAt: string, now: number): CardAge {
  const midnight = new Date(now)
  midnight.setHours(0, 0, 0, 0)
  const time = Date.parse(updatedAt)
  if (time >= midnight.getTime()) return 'today'
  if (time >= midnight.getTime() - 6 * DAY) return 'week'
  if (time >= midnight.getTime() - 29 * DAY) return 'month'
  return 'earlier'
}

/** The notes in sections, newest section first; each keeps the given order. Empty ones drop out. */
export function groupByAge(cards: Card[], now: number): { age: CardAge; cards: Card[] }[] {
  const groups = new Map<CardAge, Card[]>(cardAges.map((age) => [age, []]))
  for (const card of cards) groups.get(cardAge(card.updatedAt, now))?.push(card)
  return cardAges.flatMap((age) => {
    const list = groups.get(age) ?? []
    return list.length ? [{ age, cards: list }] : []
  })
}
