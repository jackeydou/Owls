import type { Card } from '@owlto/sdk/shared/cards'

/** A tag in use and how many notes carry it. */
export type TagCount = { tag: string; notes: number }

/** Every tag on the notes, most used first, then by name. */
export function tagCounts(cards: Card[]): TagCount[] {
  const counts = new Map<string, number>()
  for (const card of cards) for (const tag of card.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  return [...counts]
    .map(([tag, notes]) => ({ tag, notes }))
    .sort((a, b) => b.notes - a.notes || a.tag.localeCompare(b.tag))
}

/**
 * How many items of a one-line row fit in `room`, each `gap` apart. When some do not fit,
 * `more` pixels stay free for the button that shows the rest.
 */
export function fitCount(widths: number[], room: number, gap: number, more: number): number {
  const total = (count: number) =>
    widths.slice(0, count).reduce((sum, width, index) => sum + width + (index ? gap : 0), 0)
  if (total(widths.length) <= room) return widths.length
  let count = 0
  while (count < widths.length && total(count + 1) + gap + more <= room) count++
  return count
}

/**
 * The tags the row shows, in order, given which tags fit. A picked tag that would be hidden
 * moves to the front, so the row always shows what filters the list.
 */
export function rowTags(
  tags: string[],
  picked: string | null,
  fits: (order: string[]) => number
): string[] {
  const shown = tags.slice(0, fits(tags))
  if (!picked || !tags.includes(picked) || shown.includes(picked)) return shown
  const order = [picked, ...tags.filter((tag) => tag !== picked)]
  return order.slice(0, Math.max(1, fits(order)))
}

/** Characters that end a tag in the editor's tag line, as `parseTags` splits it. */
const SEPARATOR = /[,，\s]/

/** The tag being typed at `caret` in a tag line: where it starts and ends, and its text. */
export function typedTag(
  text: string,
  caret: number
): { start: number; end: number; query: string } {
  let start = caret
  while (start > 0 && !SEPARATOR.test(text[start - 1] ?? '')) start--
  let end = caret
  while (end < text.length && !SEPARATOR.test(text[end] ?? '')) end++
  return { start, end, query: text.slice(start, caret).replace(/^#/, '') }
}

/**
 * Existing tags that complete `query`: ones starting with it first, then ones containing it,
 * each group most used first, leaving out tags the note already has and an exact match.
 */
export function tagSuggestions(
  query: string,
  counts: TagCount[],
  taken: string[],
  limit = 6
): TagCount[] {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return []
  const have = new Set(taken.map((tag) => tag.toLocaleLowerCase()))
  const open = counts.filter(({ tag }) => {
    const name = tag.toLocaleLowerCase()
    return name !== needle && !have.has(name) && name.includes(needle)
  })
  const starts = open.filter(({ tag }) => tag.toLocaleLowerCase().startsWith(needle))
  const inside = open.filter(({ tag }) => !tag.toLocaleLowerCase().startsWith(needle))
  return [...starts, ...inside].slice(0, limit)
}

/** The tag line with the typed tag replaced by `tag` and a space, and the caret after it. */
export function completeTag(
  text: string,
  range: { start: number; end: number },
  tag: string
): { text: string; caret: number } {
  const before = text.slice(0, range.start)
  const after = text.slice(range.end).replace(/^[,，\s]+/, '')
  const next = `${before}${tag} ${after}`
  return { text: next, caret: before.length + tag.length + 1 }
}

/** A tag name as typed in a rename or merge field: no leading #, no surrounding space. */
export const cleanTag = (text: string) => text.trim().replace(/^#+/, '').trim()
