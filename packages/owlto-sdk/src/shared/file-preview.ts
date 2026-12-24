import { z } from 'zod'
import { openInAppIdSchema } from './open-in.js'
import { type PreviewFormat, workerActionSchema } from './router.js'

const threadBaseSchema = z.object({ kind: z.literal('thread'), routerId: z.string().uuid() })
const workerBaseSchema = workerActionSchema.extend({ kind: z.literal('worker') })

/**
 * Where a relative path in a message is looked up: the worker's folder for its own
 * conversation, the thread's folders for the Router, the folder of a file already
 * open in the viewer for a link inside it, or the bundled mini app skill's folder.
 *
 * A file's `parent` is the conversation it was opened from, so a worker's report that
 * names repository paths finds them in that worker's folders after its own folder.
 */
export const fileBaseSchema = z.discriminatedUnion('kind', [
  threadBaseSchema,
  workerBaseSchema,
  z.object({
    kind: z.literal('file'),
    path: z.string().min(1).max(4096),
    parent: z.discriminatedUnion('kind', [threadBaseSchema, workerBaseSchema]).optional()
  }),
  z.object({ kind: z.literal('miniappSkill') }),
  z.object({ kind: z.literal('none') })
])
export type FileBase = z.infer<typeof fileBaseSchema>

/** A file a message points at: the text the agent wrote, and where to look it up. */
export const fileTargetSchema = z.object({
  ref: z.string().trim().min(1).max(4096),
  base: fileBaseSchema
})
export type FileTarget = z.infer<typeof fileTargetSchema>

/** At most this many references are checked in one call. */
export const FILE_REFS_CHECK_LIMIT = 200

/** References in a message to check before they are shown as links, all under one base. */
export const fileRefsCheckSchema = z.object({
  refs: z.array(z.string().trim().min(1).max(4096)).max(FILE_REFS_CHECK_LIMIT),
  base: fileBaseSchema
})
export type FileRefsCheck = z.infer<typeof fileRefsCheckSchema>

/**
 * The base for a link inside a file open in the viewer: beside that file first, then in
 * the conversation the file was opened from.
 */
export function nestedFileBase(path: string, opener: FileBase): FileBase {
  const parent =
    opener.kind === 'thread' || opener.kind === 'worker'
      ? opener
      : opener.kind === 'file'
        ? opener.parent
        : undefined
  return parent ? { kind: 'file', path, parent } : { kind: 'file', path }
}

/** How the viewer shows a file, decided by main from its type and size. */
export type FilePreviewBody =
  /** `truncated` is true when only the start of a long file was read. */
  | { kind: 'text'; text: string; truncated: boolean }
  /**
   * An image as a data URL. An SVG, which is text, also carries its source, cut like a
   * text file; `source` is null for other images.
   */
  | {
      kind: 'image'
      dataUrl: string
      source: { text: string; truncated: boolean } | null
    }
  /** A folder's entries, folders first, each group sorted by name. */
  | { kind: 'folder'; entries: { name: string; folder: boolean }[]; truncated: boolean }
  /** A file the viewer cannot show, such as an archive or a file too large to read. */
  | { kind: 'binary' }

/**
 * A file a worker reported as a preview artifact, which the viewer can render. Only
 * reported previews in a task artifacts folder get one; any other HTML file is shown
 * as source.
 */
export type TaskPreview = {
  workerId: string
  title: string
  format: PreviewFormat
  /**
   * How the viewer can show it: rendered from an `owlto-preview://` URL served from the
   * artifacts folder, or not at all because the file grew past its format's size limit
   * after it was reported, in which case the viewer explains and shows what it can.
   */
  view: { kind: 'render'; url: string } | { kind: 'too_large'; limitBytes: number }
}

export type FilePreview = {
  /** The absolute path, which the open-in actions take back. */
  path: string
  name: string
  /** The path as the header shows it: under its project or workspace when it is in one. */
  label: string
  size: number
  /** The line the reference pointed at (`file.ts:12`), counted from 1; null for none. */
  line: number | null
  body: FilePreviewBody
  /** Set when the file is a worker's preview artifact; null for every other file. */
  taskPreview: TaskPreview | null
}

/**
 * What the viewer gets back: the file, or why there is none to show. A file outside the
 * user's projects, workspace, and worker folders is never read.
 */
export type FilePreviewResult =
  | { status: 'ok'; preview: FilePreview }
  | { status: 'missing'; ref: string }
  | { status: 'outside'; path: string }
  /**
   * The file is in a root, but the OS refused to open or read it (permissions on it or a
   * folder above it), or it changed while it was read.
   */
  | { status: 'unreadable'; path: string }
  /**
   * A folder in a worker's task artifacts: not listed, because a worker could swap it
   * while it was listed. Its files still open one by one.
   */
  | { status: 'unlisted'; path: string }

/** Opens a previewed file in an installed app; `finder` reveals it in its folder. */
export const openFileInSchema = z.object({
  path: z.string().min(1).max(4096),
  appId: openInAppIdSchema
})
export type OpenFileIn = z.infer<typeof openFileInSchema>

/** A file reference split into its path and the line it points at, if any. */
export function parseFileRef(ref: string): { path: string; line: number | null } {
  let path = ref.trim()
  if (/^file:\/\//i.test(path)) {
    path = path.replace(/^file:\/\/(localhost)?/i, '')
    try {
      path = decodeURIComponent(path)
    } catch {
      // A stray % stays as written.
    }
  }
  let line: number | null = null
  const anchor = /#L(\d+)(?:-L?\d+)?$/.exec(path)
  if (anchor) {
    line = Number(anchor[1])
    path = path.slice(0, anchor.index)
  } else {
    const suffix = /:(\d+)(?::\d+)?(?:-\d+)?$/.exec(path)
    if (suffix) {
      line = Number(suffix[1])
      path = path.slice(0, suffix.index)
    } else {
      // A symbol after a file name, as in `engine/box.py:Box` or `ipc.ts:Owlto.handle`.
      const symbol = /^(.*\.[A-Za-z0-9]+):[A-Za-z_$][\w$.]*$/.exec(path)
      if (symbol && !symbol[1].includes(':')) path = symbol[1]
    }
  }
  return { path, line: line && line > 0 ? line : null }
}

const WEB_OR_OTHER_SCHEME = /^[a-z][a-z0-9+.-]*:/i
const WINDOWS_DRIVE = /^[A-Za-z]:[\\/]/
/** File extensions a bare name like `README.md` or `ipc.ts` is taken as a file for. */
const FILE_EXTENSIONS = new Set(
  (
    'c cc cfg cjs conf cpp cs css csv cts dart diff env gif go gradle h hpp htm html ico ini ' +
    'java jpeg jpg js json json5 jsonc jsx kt kts less lock log lua m md mdx mjs mm mts patch ' +
    'php pl png proto py rb rs sass scss sh sql svg swift toml ts tsx txt vue webp xml yaml yml zig zsh'
  ).split(' ')
)

/**
 * True when a link or inline code reads as a local file path, such as
 * `src/main/app/ipc.ts:134`, `./README.md`, `~/notes/a.md`, or `file:///tmp/x.txt`.
 * Web links, anchors, and words like `window.open` are not.
 */
export function looksLikeFilePath(text: string): boolean {
  const value = text.trim()
  if (!value || value.length > 1024 || /\s/.test(value)) return false
  if (/^file:\/\//i.test(value)) return true
  if (WINDOWS_DRIVE.test(value)) return true
  if (WEB_OR_OTHER_SCHEME.test(value) || value.startsWith('#') || value.startsWith('//'))
    return false
  const { path } = parseFileRef(value)
  // `=` reads as an assignment such as `APP_URL=http://127.0.0.1:5480` or `MODE=A/B/C`.
  if (!path || /[<>"'`|*?{}()[\]=]/.test(path)) return false
  if (path.startsWith('/') || path.startsWith('~/') || path.startsWith('./')) return true
  if (path.startsWith('../')) return true
  const name = path.split('/').at(-1) ?? ''
  const dot = name.lastIndexOf('.')
  if (dot > 0 && FILE_EXTENSIONS.has(name.slice(dot + 1).toLowerCase())) return true
  // A folder path like `src/main/app`. One slash is too often a branch (`origin/main`) or `and/or`.
  return path.split('/').length > 2 && /[A-Za-z]/.test(path) && !path.endsWith('/')
}

/** True when a Markdown link's target is a local file rather than a web page or an anchor. */
export function isLocalHref(href: string): boolean {
  const value = href.trim()
  if (looksLikeFilePath(value)) return true
  return (
    value !== '' &&
    !/\s/.test(value) &&
    !WEB_OR_OTHER_SCHEME.test(value) &&
    !value.startsWith('#') &&
    !value.startsWith('//')
  )
}

/** YAML frontmatter at the very start of a Markdown file, as skills and notes carry. */
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/

/**
 * Markdown with its frontmatter shown as a YAML block, as GitHub does, instead of the closing
 * `---` turning the fields into one large heading.
 */
export function frontmatterAsCode(text: string): string {
  const match = FRONTMATTER.exec(text)
  if (!match) return text
  const fence = match[1].includes('```') ? '~~~' : '```'
  return `${fence}yaml\n${match[1]}\n${fence}\n\n${text.slice(match[0].length)}`
}
