import { MINIAPP_ID_MAX_LENGTH, MINIAPP_ID_PATTERN } from './miniapps.js'

/**
 * Note directives: one line such as `::html{src="chart.html" height=360}` that a note body
 * holds on its own, which Owlto draws as a block. `::html` is an HTML page in a sandboxed
 * frame; the file it names sits in the note's own assets folder, `assets/<noteId>/` next to
 * the note files, so a long page stays out of the note's Markdown. `::app{id=…}` is a card
 * for a mini app that opens the app's window; it never runs the app inside the note.
 *
 * The syntax is a subset of the generic directives proposal (leaf directives): a name, then
 * `key="value"`, `key='value'`, or `key=value` attributes in braces. Anything else on the
 * line, or a name Owlto does not know, leaves the line as ordinary text.
 */

/** The directives Owlto draws, sorted. */
export const NOTE_DIRECTIVE_NAMES = ['app', 'html'] as const
export type NoteDirectiveName = (typeof NOTE_DIRECTIVE_NAMES)[number]

export type NoteDirective = {
  name: NoteDirectiveName
  /** The attributes as written, keyed by name; a later repeat wins. */
  attrs: Readonly<Record<string, string>>
}

/** The URL scheme the app loads note assets from: `owlto-note-asset://<noteId>/<path>`. */
export const NOTE_ASSET_SCHEME = 'owlto-note-asset'

/** The folder next to the note files that holds one folder of assets per note id. */
export const NOTE_ASSETS_FOLDER = 'assets'

/** Note ids as the notes store makes them; only these name an assets folder. */
export const NOTE_ID_PATTERN = /^c_[0-9a-f]{12}$/

/** Most folder levels an asset path may have below the note's folder, file included. */
const ASSET_PATH_DEPTH = 6
const ASSET_SEGMENT_LENGTH = 128

/** The height a frame starts at when the directive names none, in CSS pixels. */
export const NOTE_FRAME_DEFAULT_HEIGHT = 320
export const NOTE_FRAME_MIN_HEIGHT = 80
export const NOTE_FRAME_MAX_HEIGHT = 2000

const LINE = /^::([a-z][a-z0-9-]*)\{(.*)\}[ \t]*$/
const ATTR = /\s*([A-Za-z_][\w-]*)(?:=(?:"([^"]*)"|'([^']*)'|([^\s"'=}]+)))?/y

const isDirectiveName = (name: string): name is NoteDirectiveName =>
  (NOTE_DIRECTIVE_NAMES as readonly string[]).includes(name)

/** Reads one line as a note directive; null when it is not one Owlto draws. */
export function parseNoteDirective(line: string): NoteDirective | null {
  const match = LINE.exec(line)
  if (!match) return null
  const [, name = '', body = ''] = match
  if (!isDirectiveName(name)) return null
  const attrs: Record<string, string> = {}
  ATTR.lastIndex = 0
  while (ATTR.lastIndex < body.length) {
    const start = ATTR.lastIndex
    const attr = ATTR.exec(body)
    if (!attr) {
      if (body.slice(start).trim() === '') break
      return null
    }
    const [, key = '', double, single, bare] = attr
    attrs[key] = double ?? single ?? bare ?? ''
  }
  return { name, attrs }
}

/**
 * The path segments of an asset a note names, or null when the path could leave the
 * note's folder or is not a plain relative path: no leading slash, scheme, backslash,
 * `.` or `..` segment, query, or fragment.
 */
export function noteAssetSegments(path: string): string[] | null {
  if (!path || path.startsWith('/') || /[\\\0?#]/.test(path) || /^[a-z][a-z0-9+.-]*:/i.test(path))
    return null
  const segments = path.split('/')
  if (segments.length > ASSET_PATH_DEPTH) return null
  for (const segment of segments)
    if (
      !segment ||
      segment === '.' ||
      segment === '..' ||
      segment.length > ASSET_SEGMENT_LENGTH ||
      segment.startsWith('.')
    )
      return null
  return segments
}

/** The URL the app loads a note's asset from, or null for an id or path that names none. */
export function noteAssetUrl(noteId: string, path: string): string | null {
  const segments = noteAssetSegments(path)
  if (!segments || !NOTE_ID_PATTERN.test(noteId)) return null
  return `${NOTE_ASSET_SCHEME}://${noteId}/${segments.map(encodeURIComponent).join('/')}`
}

/** A frame height from a directive's `height` attribute, kept in range; the default otherwise. */
export function noteFrameHeight(value: string | undefined): number {
  const height = value === undefined ? Number.NaN : Number.parseInt(value, 10)
  if (!Number.isFinite(height)) return NOTE_FRAME_DEFAULT_HEIGHT
  return Math.min(NOTE_FRAME_MAX_HEIGHT, Math.max(NOTE_FRAME_MIN_HEIGHT, height))
}

/**
 * The directives a Router or worker message draws. A message has no files folder, so only
 * directives that need none: `::app`.
 */
export const MESSAGE_DIRECTIVE_NAMES: readonly NoteDirectiveName[] = ['app']

/** The mini app an `::app` directive names, or null when its `id` is missing or not an app id. */
export function directiveAppId(directive: NoteDirective): string | null {
  if (directive.name !== 'app') return null
  const id = directive.attrs.id ?? ''
  return id.length <= MINIAPP_ID_MAX_LENGTH && MINIAPP_ID_PATTERN.test(id) ? id : null
}

/** The message a note asset page posts to the app with its content height. */
export const NOTE_FRAME_HEIGHT_MESSAGE = 'owlto-note-frame-height'
