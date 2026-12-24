import type { Dirent } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, extname, isAbsolute, join, relative } from 'node:path'
import type { FilePreviewBody, FilePreviewResult, TaskPreview } from '../../shared/file-preview.js'
import { parseFileRef } from '../../shared/file-preview.js'
import { isWithin, normalizePath } from '../../shared/workspace.js'
import {
  atOrUnder,
  type ContainedFile,
  listContained,
  openContained,
  readOpened
} from './contained-file.js'

/** Text past this is cut, so a huge log cannot stall the viewer. */
export const TEXT_PREVIEW_BYTES = 1024 * 1024
/** Images past this are not inlined as data URLs. */
export const IMAGE_PREVIEW_BYTES = 16 * 1024 * 1024
/** A folder lists at most this many entries. */
export const FOLDER_PREVIEW_ENTRIES = 500

const IMAGE_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml'
}

/**
 * A folder files may be previewed from, with the name its files are labeled under.
 * `resolved` marks a path that is already resolved and checked, such as the task
 * artifacts root: it is the trust anchor as given and is never resolved again, so the
 * path being swapped for a symlink later cannot move the boundary. Other roots are the
 * user's own folders and are resolved when a file is looked up.
 */
export type PreviewRoot = { path: string; name: string; resolved?: true }

const expandHome = (path: string) =>
  path === '~' ? homedir() : path.startsWith('~/') ? join(homedir(), path.slice(2)) : path

/**
 * Whether a path is there: `found`, `missing` (it or a folder on the way does not exist),
 * or `denied` (the OS would not say, such as a folder above it without search permission).
 */
async function probe(path: string): Promise<'found' | 'missing' | 'denied'> {
  try {
    await stat(path)
    return 'found'
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return code === 'EACCES' || code === 'EPERM' ? 'denied' : 'missing'
  }
}

/**
 * A folder that is gone and where its files are now, such as a removed worker's worktree
 * and the same place in the project's own checkout.
 */
export type MovedFolder = { from: string; to: string }

/**
 * The absolute path a reference names. An absolute or `~` path stands as written, unless it
 * is missing and inside a moved folder, where it is tried at the folder's new place. A
 * relative one is tried under each base folder in order. The first that exists wins; one
 * the OS would not check (`denied`) is kept only in case no later base has the file, so a
 * folder without search permission in an early base cannot hide a readable file in a later one.
 */
export async function resolveFileRef(
  ref: string,
  bases: readonly string[],
  moved: readonly MovedFolder[] = []
): Promise<{ path: string; line: number | null } | null> {
  const parsed = parseFileRef(ref)
  const path = expandHome(parsed.path)
  if (isAbsolute(path)) {
    const written = normalizePath(path)
    if ((await probe(written)) !== 'missing') return { path: written, line: parsed.line }
    for (const folder of moved) {
      if (!isWithin(written, folder.from)) continue
      const candidate = normalizePath(join(folder.to, relative(folder.from, written)))
      if ((await probe(candidate)) === 'found') return { path: candidate, line: parsed.line }
    }
    return { path: written, line: parsed.line }
  }
  let denied: string | null = null
  for (const base of bases) {
    const candidate = normalizePath(join(base, path))
    const present = await probe(candidate)
    if (present === 'found') return { path: candidate, line: parsed.line }
    if (present === 'denied') denied ??= candidate
  }
  return denied ? { path: denied, line: parsed.line } : null
}

/** Where a file was found: its resolved path, the root that labels it, and the root's anchor. */
type FoundRoot = {
  real: string
  root: PreviewRoot
  /** The labeling root's resolved path, which reads are checked against. */
  at: string
  /** True when the file is inside a resolved anchor, whichever root labels it. */
  anchored: boolean
}

/**
 * The root a path is under once symlinks are followed, or null. Files outside the user's
 * projects, workspace, and worker folders are not read, whatever a message links to.
 *
 * Resolved anchors (the task artifacts root) keep their rules whatever other roots the
 * user has: a user root at or under an anchor is left out, so it can never stand in for
 * the anchor or be resolved through a swapped path, and `anchored` says whether the file
 * is inside any anchor even when a user root above it labels it.
 */
export async function containingRoot(
  path: string,
  roots: readonly PreviewRoot[],
  /**
   * Reserved places (the task artifacts location) that are read only through a resolved
   * anchor. They hold whether or not that anchor is still valid: a path there with no
   * valid anchor around it is outside, and a user root there is left out.
   */
  reserved: readonly string[] = []
): Promise<FoundRoot | null> {
  const real = await realpath(path).catch(() => null)
  if (!real) return null
  const anchors = roots.filter((root) => root.resolved).map((root) => root.path)
  const underAnchor = (folder: string) => anchors.some((anchor) => isWithin(folder, anchor))
  const inReserved = async (folder: string) => {
    for (const location of reserved) if (await atOrUnder(folder, location)) return true
    return false
  }
  const covered = await inReserved(path)
  if (covered && !underAnchor(real)) return null
  let best: { root: PreviewRoot; at: string } | null = null
  for (const root of roots) {
    const at = root.resolved ? root.path : await realpath(root.path).catch(() => null)
    if (!at || !isWithin(real, at)) continue
    if (
      !root.resolved &&
      (underAnchor(root.path) || underAnchor(at) || (await inReserved(root.path)))
    )
      continue
    // The deepest root names the file best, e.g. a worktree over the workspace that holds it.
    if (!best || at.length > best.at.length) best = { root, at }
  }
  return best ? { real, ...best, anchored: covered || underAnchor(real) } : null
}

/** True when a buffer looks like text: no NUL byte in its first 8 KB. */
function isText(buffer: Buffer): boolean {
  return !buffer.subarray(0, 8192).includes(0)
}

function folderBody(dirents: Dirent[]): FilePreviewBody {
  const entries = dirents
    .map((entry) => ({ name: entry.name, folder: entry.isDirectory() }))
    .sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name))
  return {
    kind: 'folder',
    entries: entries.slice(0, FOLDER_PREVIEW_ENTRIES),
    truncated: entries.length > FOLDER_PREVIEW_ENTRIES
  }
}

/** What the viewer shows for an opened file, read from its handle. */
async function fileBody(file: ContainedFile): Promise<FilePreviewBody> {
  const extension = extname(file.real).toLowerCase()
  const type = IMAGE_TYPES[extension]
  if (type) {
    if (file.size > IMAGE_PREVIEW_BYTES) return { kind: 'binary' }
    const { data, complete } = await readOpened(file, file.size)
    // An image cut short (the file shrank while it was read) is a read error, not a smaller image.
    if (!complete) throw new Error('The image changed while it was read.')
    return {
      kind: 'image',
      dataUrl: `data:${type};base64,${data.toString('base64')}`,
      source: extension === '.svg' ? textOf(data, !complete) : null
    }
  }
  const { data, complete } = await readOpened(file, TEXT_PREVIEW_BYTES)
  if (!isText(data)) return { kind: 'binary' }
  return { kind: 'text', ...textOf(data, !complete) }
}

/** The start of a file as text, cut at `TEXT_PREVIEW_BYTES`; `cut` when the read did not reach its end. */
function textOf(data: Buffer, cut: boolean): { text: string; truncated: boolean } {
  const truncated = cut || data.length > TEXT_PREVIEW_BYTES
  let text = data.subarray(0, TEXT_PREVIEW_BYTES).toString('utf8')
  // A cut can split a multi-byte character; drop the broken tail.
  if (truncated) text = text.replace(/\uFFFD+$/, '')
  return { text, truncated }
}

/** Finds the worker preview a file is, by the resolved path of the file actually open. */
export type TaskPreviewLookup = (realPath: string) => Promise<TaskPreview | null>

/** Where the viewer looks beyond the bases and roots. */
export type PreviewOptions = {
  /** Places read only through a resolved anchor; see `containingRoot`. */
  reserved?: readonly string[]
  /** Folders that are gone, tried at their new place for an absolute path inside them. */
  moved?: readonly MovedFolder[]
}

/**
 * Whether the viewer would open what a reference names: it is found under a base (or as
 * written) and lies under a root. Only checks, reads nothing, so a message can show the
 * references that open as links and leave the rest as plain code.
 */
export async function fileRefOpens(
  ref: string,
  bases: readonly string[],
  roots: readonly PreviewRoot[],
  options: PreviewOptions = {}
): Promise<boolean> {
  const { reserved = [], moved = [] } = options
  const resolved = await resolveFileRef(ref, bases, moved)
  if (!resolved || (await probe(resolved.path)) !== 'found') return false
  return (await containingRoot(resolved.path, roots, reserved)) !== null
}

/**
 * Reads the file or folder a reference names for the viewer, once it is found under one
 * of the bases (for a relative path) and checked to be under one of the roots. A file is
 * read through `openContained`, so what is shown is the file that passed the check; the
 * preview lookup, when given, sees that same file's resolved path before it is read.
 */
export async function previewFileRef(
  ref: string,
  bases: readonly string[],
  roots: readonly PreviewRoot[],
  options: PreviewOptions & { lookup?: TaskPreviewLookup | null } = {}
): Promise<FilePreviewResult> {
  const { lookup = null, reserved = [], moved = [] } = options
  const resolved = await resolveFileRef(ref, bases, moved)
  if (!resolved) return { status: 'missing', ref }
  const present = await probe(resolved.path)
  if (present === 'missing') return { status: 'missing', ref }
  if (present === 'denied') {
    // Only for a path inside a root: the viewer says nothing about places outside them.
    const inRoot = roots.some((root) => isWithin(resolved.path, root.path))
    return inRoot
      ? { status: 'unreadable', path: resolved.path }
      : { status: 'outside', path: resolved.path }
  }
  const found = await containingRoot(resolved.path, roots, reserved)
  if (!found) return { status: 'outside', path: resolved.path }
  return readPreview(resolved.path, resolved.line, found, lookup)
}

/**
 * Reads what the viewer shows, through the contained reads with `found.at` as the anchor.
 * A failure is its own result: outside (moved or swapped since the check), unreadable
 * (the OS refused), or, for a FIFO or device, a binary body that says it cannot be shown.
 */
async function readPreview(
  path: string,
  line: number | null,
  found: FoundRoot,
  lookup: TaskPreviewLookup | null
): Promise<FilePreviewResult> {
  const inside = normalizePath(relative(found.root.path, path))
  const head = {
    path: normalizePath(path),
    name: basename(path) || path,
    label: inside && !inside.startsWith('..') ? `${found.root.name}/${inside}` : path
  }
  const outside = { status: 'outside', path } as const
  const unreadable = { status: 'unreadable', path } as const
  const info = await stat(found.real).catch(() => null)
  if (!info) return outside
  if (info.isDirectory()) {
    // A resolved anchor is worker-writable, and a folder cannot be listed from a checked
    // handle, so no folder inside one is listed; their files still open one by one.
    if (found.anchored) return { status: 'unlisted', path }
    const listed = await listContained(path, found.at)
    if (!listed.ok) return listed.reason === 'unreadable' ? unreadable : outside
    const body = folderBody(listed.value)
    return { status: 'ok', preview: { ...head, size: 0, line: null, body, taskPreview: null } }
  }
  const opened = await openContained(path, found.at)
  if (!opened.ok) {
    if (opened.reason === 'outside') return outside
    if (opened.reason === 'unreadable') return unreadable
    const body = { kind: 'binary' } as const
    return { status: 'ok', preview: { ...head, size: 0, line, body, taskPreview: null } }
  }
  const file = opened.value
  try {
    const taskPreview = lookup ? await lookup(file.real) : null
    const body = await fileBody(file)
    return { status: 'ok', preview: { ...head, size: file.size, line, body, taskPreview } }
  } catch {
    return unreadable
  } finally {
    await file.handle.close().catch(() => {})
  }
}
