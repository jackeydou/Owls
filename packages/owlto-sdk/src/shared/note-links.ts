import { NOTE_ID_PATTERN } from './note-directives.js'

/**
 * Links from one note to another. A link is plain Markdown whose URL names the target by
 * its id, `[Title](owlto://note/c_0123456789ab)`, so it survives the target's rename (the
 * file is renamed with its title) and reads as an ordinary link in other editors and on
 * GitHub. The link text is whatever was written; Owlto never rewrites other notes when a
 * title changes.
 *
 * `[[Title]]`, as Obsidian writes it, is read too, by title, so notes brought over from
 * there still jump. Owlto itself writes only id links.
 */

export const NOTE_LINK_PREFIX = 'owlto://note/'

/** The link URL for a note id. */
export const noteLinkUrl = (noteId: string) => `${NOTE_LINK_PREFIX}${noteId}`

/** The note id a link URL names, or null when it is not a note link. */
export function noteIdFromUrl(url: string): string | null {
  if (!url.toLowerCase().startsWith(NOTE_LINK_PREFIX)) return null
  const id = url.slice(NOTE_LINK_PREFIX.length).replace(/[/?#].*$/, '')
  return NOTE_ID_PATTERN.test(id) ? id : null
}

/** Escapes a title for a Markdown link's text, so brackets and backslashes stay literal. */
export const escapeLinkText = (text: string) =>
  text.replace(/[\\[\]]/g, (char) => `\\${char}`).replace(/\s+/g, ' ')

/** A whole Markdown link to a note. */
export const noteLinkMarkdown = (noteId: string, title: string) =>
  `[${escapeLinkText(title.trim()) || noteId}](${noteLinkUrl(noteId)})`

const ID_LINK = /owlto:\/\/note\/(c_[0-9a-f]{12})(?![0-9a-z])/gi

/** Matches `[[Title]]` and `[[Title|shown text]]`; group 1 is the title. */
export const WIKI_LINK = /\[\[([^[\]|\n]+)(?:\|[^[\]\n]*)?\]\]/g

/** Fenced and inline code, which holds examples rather than links. */
const CODE = /(^|\n)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(\n\2[ \t]*(?=\n|$)|$)|`[^`\n]+`/g

/** Note ids linked from a body, in order of first appearance, without code. */
export function noteLinkIds(body: string): string[] {
  const text = body.replace(CODE, ' ')
  const ids = new Set<string>()
  for (const match of text.matchAll(ID_LINK)) ids.add((match[1] ?? '').toLowerCase())
  return [...ids]
}

/** Titles linked as `[[Title]]` from a body, in order of first appearance, without code. */
export function wikiLinkTitles(body: string): string[] {
  const text = body.replace(CODE, ' ')
  const titles = new Set<string>()
  for (const match of text.matchAll(WIKI_LINK)) {
    const title = (match[1] ?? '').trim()
    if (title) titles.add(title)
  }
  return [...titles]
}

/** Compares titles the way `[[Title]]` finds a note: case and spacing ignored. */
export const titleKey = (title: string) => title.trim().replace(/\s+/g, ' ').toLowerCase()

type Linkable = { id: string; title: string; updatedAt: string }

/**
 * The note a `[[Title]]` names. When several notes share the title, the one changed most
 * recently wins, so the answer does not depend on scan order.
 */
export function findByTitle<T extends Linkable>(notes: readonly T[], title: string): T | null {
  const key = titleKey(title)
  let best: T | null = null
  for (const note of notes) {
    if (titleKey(note.title) !== key) continue
    if (!best || note.updatedAt > best.updatedAt) best = note
    else if (note.updatedAt === best.updatedAt && note.id < best.id) best = note
  }
  return best
}
