import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  writeSync
} from 'node:fs'
import { dirname, extname, join } from 'node:path'
import {
  NOTE_ASSET_SCHEME,
  NOTE_ASSETS_FOLDER,
  NOTE_FRAME_HEIGHT_MESSAGE,
  NOTE_ID_PATTERN,
  noteAssetSegments
} from '../../shared/note-directives.js'
import { insideResolved } from '../app/contained-file.js'
import { OwltoError } from '../app/errors.js'
import {
  sandboxedCsp,
  sandboxedNotFound,
  sandboxedRequest,
  serveSandboxedFile
} from '../app/sandboxed-files.js'

/** Largest note asset the protocol serves. */
export const NOTE_ASSET_SERVE_BYTES = 32 * 1024 * 1024
/** What an agent may write into a note's assets folder: text files a page is made of. */
export const NOTE_ASSET_WRITE_EXTENSIONS = [
  '.css',
  '.htm',
  '.html',
  '.js',
  '.json',
  '.mjs',
  '.svg',
  '.txt'
] as const
/** Most files one save_note or edit_note call writes. */
export const NOTE_ASSET_WRITE_FILES = 20
/** Most characters in one file, and in all the files of one call. */
export const NOTE_ASSET_FILE_CHARS = 1_000_000
export const NOTE_ASSET_TOTAL_CHARS = 4_000_000

export type NoteAssetFile = { path: string; content: string }
/** A file in a note's assets folder, as read_note lists it. */
export type NoteAssetEntry = { path: string; bytes: number }
/** Most files read_note lists for one note. */
export const NOTE_ASSET_LIST_LIMIT = 200
/** Most characters read_note returns of one asset file; longer files are cut. */
export const NOTE_ASSET_READ_CHARS = 100_000

/** The policy note pages carry: sandboxed, but they may load and fetch https/wss URLs. */
export const noteAssetCsp = (): string => sandboxedCsp({ network: true })

const invalid = (message: string) => new OwltoError('invalid_request', message)

/**
 * Checks the files an agent wants to write into a note's assets folder, before anything is
 * saved: plain relative paths, page file types, sizes. Returns their segments in order.
 */
export function checkNoteAssetFiles(files: readonly NoteAssetFile[]): string[][] {
  if (files.length > NOTE_ASSET_WRITE_FILES)
    throw invalid(`Give at most ${NOTE_ASSET_WRITE_FILES} files at once.`)
  let total = 0
  const seen = new Set<string>()
  return files.map((file) => {
    const segments = noteAssetSegments(file.path)
    if (!segments)
      throw invalid(
        `File path "${file.path}" must be a plain relative path such as "chart.html" or "lib/app.js".`
      )
    const ext = extname(file.path).toLowerCase()
    if (!(NOTE_ASSET_WRITE_EXTENSIONS as readonly string[]).includes(ext))
      throw invalid(
        `File "${file.path}" must end in one of ${NOTE_ASSET_WRITE_EXTENSIONS.join(', ')}.`
      )
    const key = segments.join('/').toLowerCase()
    if (seen.has(key)) throw invalid(`File "${file.path}" is given twice.`)
    seen.add(key)
    if (file.content.length > NOTE_ASSET_FILE_CHARS)
      throw invalid(`File "${file.path}" is longer than ${NOTE_ASSET_FILE_CHARS} characters.`)
    total += file.content.length
    if (total > NOTE_ASSET_TOTAL_CHARS)
      throw invalid(`The files together are longer than ${NOTE_ASSET_TOTAL_CHARS} characters.`)
    return segments
  })
}

/**
 * A script added to every HTML page the protocol serves: it posts the page's content height
 * to the app, which sizes the frame to fit (within the directive's range).
 */
const HEIGHT_SCRIPT = `<script>(()=>{let last=0;const post=()=>{const h=Math.ceil(document.documentElement.getBoundingClientRect().height);if(h!==last){last=h;parent.postMessage({type:${JSON.stringify(NOTE_FRAME_HEIGHT_MESSAGE)},height:h},'*')}};addEventListener('load',post);new ResizeObserver(post).observe(document.documentElement)})()</script>`
const withHeightScript = (html: Buffer) =>
  Buffer.concat([html, Buffer.from(`\n${HEIGHT_SCRIPT}\n`)])

const isRealDirectory = (path: string) => {
  try {
    return lstatSync(path).isDirectory()
  } catch {
    return false
  }
}

/**
 * Each note's files besides its Markdown: `<notes folder>/assets/<noteId>/`, such as the
 * HTML page a `::html{src=…}` line shows. The protocol serves them to sandboxed frames,
 * agents write them through save_note and edit_note, and a note's folder goes to the Trash
 * with the note.
 *
 * Trust is anchored on the notes folder: the assets root is its resolved path plus one plain
 * folder, and a note's folder is that plus the note id, each counting only while it is a
 * real directory. A symlink at either level, or anything a symlink inside points at, is
 * outside.
 */
export class NoteAssets {
  constructor(private readonly notesFolder: () => string) {}

  /** The assets root as written, for docs and messages. */
  root(): string {
    return join(this.notesFolder(), NOTE_ASSETS_FOLDER)
  }

  /** A note's assets folder, resolved and trusted, or null when it does not exist. */
  private trustedFolder(noteId: string): string | null {
    if (!NOTE_ID_PATTERN.test(noteId)) return null
    let notes: string
    try {
      notes = realpathSync(this.notesFolder())
    } catch {
      return null
    }
    const root = join(notes, NOTE_ASSETS_FOLDER)
    const folder = join(root, noteId)
    return isRealDirectory(root) && isRealDirectory(folder) ? folder : null
  }

  /**
   * Answers a note asset protocol request: GET or HEAD for a live note's own files, by
   * extension; everything else is a 404 that names nothing on disk.
   */
  async respond(
    request: { url: string; method: string },
    live: (noteId: string) => boolean
  ): Promise<Response> {
    const parsed = sandboxedRequest(request, NOTE_ASSET_SCHEME)
    if (!parsed || !live(parsed.host)) return sandboxedNotFound()
    const base = this.trustedFolder(parsed.host)
    if (!base) return sandboxedNotFound()
    return serveSandboxedFile({
      base,
      ...parsed,
      method: request.method,
      limit: NOTE_ASSET_SERVE_BYTES,
      page: withHeightScript,
      csp: noteAssetCsp()
    })
  }

  /**
   * Writes files into a note's assets folder, creating it, replacing files of the same name.
   * Paths are checked first (`checkNoteAssetFiles`); a write never follows a symlink.
   * Returns the paths written, as a note's directives name them.
   */
  write(noteId: string, files: readonly NoteAssetFile[]): string[] {
    if (!files.length) return []
    if (!NOTE_ID_PATTERN.test(noteId)) throw invalid('This note cannot hold files.')
    const segments = checkNoteAssetFiles(files)
    const notes = realpathSync(this.notesFolder())
    const root = join(notes, NOTE_ASSETS_FOLDER)
    const folder = join(root, noteId)
    mkdirSync(folder, { recursive: true })
    if (!isRealDirectory(root) || !isRealDirectory(folder))
      throw invalid('The note files folder is not a plain folder.')
    return files.map((file, index) => {
      const parts = segments[index] ?? []
      const target = join(folder, ...parts)
      mkdirSync(dirname(target), { recursive: true })
      if (!insideResolved(realpathSync(dirname(target)), folder))
        throw invalid(`File path "${file.path}" leads outside the note's folder.`)
      const fd = openSync(
        target,
        constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | (constants.O_NOFOLLOW ?? 0),
        0o644
      )
      try {
        writeSync(fd, file.content)
      } finally {
        closeSync(fd)
      }
      return parts.join('/')
    })
  }

  /**
   * Lists a note's files, sorted by path, at most `NOTE_ASSET_LIST_LIMIT`. Symlinks and
   * hidden entries are left out, as the protocol would not serve them.
   */
  list(noteId: string): { files: NoteAssetEntry[]; truncated: boolean } {
    const folder = this.trustedFolder(noteId)
    if (!folder) return { files: [], truncated: false }
    const files: NoteAssetEntry[] = []
    const walk = (dir: string, prefix: string[]) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const parts = [...prefix, entry.name]
        if (!noteAssetSegments(parts.join('/'))) continue
        if (entry.isDirectory()) walk(join(dir, entry.name), parts)
        else if (entry.isFile())
          files.push({ path: parts.join('/'), bytes: lstatSync(join(dir, entry.name)).size })
      }
    }
    walk(folder, [])
    files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    return {
      files: files.slice(0, NOTE_ASSET_LIST_LIMIT),
      truncated: files.length > NOTE_ASSET_LIST_LIMIT
    }
  }

  /**
   * Reads one of a note's text files (the kinds an agent may write), cut at
   * `NOTE_ASSET_READ_CHARS`. Like `write`, it never follows a symlink out of the note's folder.
   */
  read(noteId: string, path: string): { content: string; truncated: boolean } {
    const segments = noteAssetSegments(path)
    if (!segments)
      throw invalid(`File path "${path}" must be a plain relative path such as "chart.html".`)
    const ext = extname(path).toLowerCase()
    if (!(NOTE_ASSET_WRITE_EXTENSIONS as readonly string[]).includes(ext))
      throw invalid(
        `File "${path}" is not a text file read_note can show (${NOTE_ASSET_WRITE_EXTENSIONS.join(', ')}).`
      )
    const folder = this.trustedFolder(noteId)
    const missing = () => invalid(`The note has no file "${path}".`)
    if (!folder) throw missing()
    const target = join(folder, ...segments)
    let fd: number
    try {
      if (!insideResolved(realpathSync(dirname(target)), folder)) throw missing()
      fd = openSync(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    } catch (error) {
      if (error instanceof OwltoError) throw error
      throw missing()
    }
    try {
      if (!fstatSync(fd).isFile()) throw missing()
      // Read a little past the cut, in bytes, so a long file is known to be long.
      const limit = NOTE_ASSET_READ_CHARS * 4 + 4
      const buffer = Buffer.alloc(limit)
      let length = 0
      while (length < limit) {
        const read = readSync(fd, buffer, length, limit - length, null)
        if (read === 0) break
        length += read
      }
      const text = buffer.subarray(0, length).toString('utf8')
      const truncated = length === limit || text.length > NOTE_ASSET_READ_CHARS
      return { content: truncated ? text.slice(0, NOTE_ASSET_READ_CHARS) : text, truncated }
    } finally {
      closeSync(fd)
    }
  }

  /** Moves a note's assets folder to the Trash, if it has one. Errors are left to the caller. */
  async trash(noteId: string, trash: (path: string) => Promise<void>): Promise<void> {
    const folder = this.trustedFolder(noteId)
    if (folder) await trash(folder)
  }
}
