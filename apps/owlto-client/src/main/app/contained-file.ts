import { constants, type Dirent } from 'node:fs'
import { type FileHandle, lstat, open, readdir, realpath, stat } from 'node:fs/promises'
import { basename, dirname, join, resolve, sep } from 'node:path'

/** True when `path` is `folder` or below it; both must already be resolved paths. */
export const insideResolved = (path: string, folder: string) =>
  path === folder || path.startsWith(folder.endsWith(sep) ? folder : `${folder}${sep}`)

/** A regular file open for reading, checked to be inside its root. */
export type ContainedFile = {
  handle: FileHandle
  /** The file's resolved path, which is the file the handle has open. */
  real: string
  size: number
}

/**
 * Why a contained read failed: the entry is not a regular file (a folder, FIFO, or
 * device), it is outside the root or changed during the check, or the OS refused to
 * open or read it (permissions, I/O). Callers show these differently; none is success.
 */
export type ContainedFailure = 'not_file' | 'outside' | 'unreadable'

export type ContainedResult<T> = { ok: true; value: T } | { ok: false; reason: ContainedFailure }

const failed = (reason: ContainedFailure) => ({ ok: false, reason }) as const

/**
 * Opens a regular file for reading only if the file actually opened lies inside `root`.
 * `root` is the trust anchor: an already resolved, already checked folder path. It is
 * used as given and never resolved again here, so a root path swapped for a symlink
 * after it was checked cannot move the boundary. Every reader of a file a worker or a
 * message points at goes through this:
 *
 * 1. The file is opened first, non-blocking, so a FIFO or device cannot hang the caller
 *    before any check runs (O_NONBLOCK has no effect on a regular file's reads).
 * 2. The open handle must be a regular file.
 * 3. The path is resolved and must be inside `root` (and not `root` itself).
 * 4. The resolved path must name the very file that is open: same device and inode.
 *
 * Callers read from the returned handle with `readOpened`, never the path again. The
 * caller closes the handle.
 */
export async function openContained(
  path: string,
  root: string
): Promise<ContainedResult<ContainedFile>> {
  let handle: FileHandle
  try {
    handle = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0))
  } catch (error) {
    return failed(openFailure(error))
  }
  const fail = async (reason: ContainedFailure) => {
    await handle.close().catch(() => {})
    return failed(reason)
  }
  try {
    const opened = await handle.stat()
    if (!opened.isFile()) return fail('not_file')
    const real = await realpath(path)
    if (real === root || !insideResolved(real, root)) return fail('outside')
    const named = await stat(real)
    if (named.ino !== opened.ino || named.dev !== opened.dev) return fail('outside')
    return { ok: true, value: { handle, real, size: opened.size } }
  } catch {
    // The path vanished or changed while it was checked.
    return fail('outside')
  }
}

function openFailure(error: unknown): ContainedFailure {
  const code = (error as NodeJS.ErrnoException).code
  // A path that is gone or that loops is the same as one outside: nothing to show.
  if (code === 'ENOENT' || code === 'ENOTDIR' || code === 'ELOOP') return 'outside'
  if (code === 'EISDIR') return 'not_file'
  return 'unreadable'
}

/**
 * Up to `bytes` of an opened file from its start, read from its handle. A read may return
 * fewer bytes than asked without being at the end, so it reads until `bytes` (capped at the
 * size the handle reported) or the end of the file. `complete` is true when the whole file
 * as opened was read; a caller that asked for less marks the result truncated from it.
 */
export async function readOpened(
  file: ContainedFile,
  bytes: number
): Promise<{ data: Buffer; complete: boolean }> {
  const length = Math.max(0, Math.min(bytes, file.size))
  const buffer = Buffer.alloc(length)
  let filled = 0
  while (filled < length) {
    const { bytesRead } = await file.handle.read(buffer, filled, length - filled, filled)
    if (bytesRead === 0) break
    filled += bytesRead
  }
  return { data: buffer.subarray(0, filled), complete: filled === file.size }
}

/**
 * Lists a folder of one of the user's own roots, when its resolved path is inside `root`.
 * The listing is by path: Node cannot list a folder from an open handle (on macOS,
 * `opendir('/dev/fd/N')` fails with ENOTDIR), so it is not bound to the folder that was
 * checked, and callers must not use it where a worker can swap the folder while it is
 * listed (the viewer lists no folder inside a resolved anchor). What it does catch is a
 * visible change: a folder renamed, moved, or replaced by the time the listing returns
 * (another resolved path, or another device or inode) gives no listing rather than a
 * stale one. Names listed here are only names: opening any of them goes through
 * `openContained` again.
 */
export async function listContained(
  path: string,
  root: string
): Promise<ContainedResult<Dirent[]>> {
  try {
    const real = await realpath(path)
    if (!insideResolved(real, root)) return failed('outside')
    const before = await stat(real)
    if (!before.isDirectory()) return failed('not_file')
    const entries = await readdir(real, { withFileTypes: true })
    const again = await realpath(path).catch(() => null)
    const after = again === real ? await stat(real).catch(() => null) : null
    if (!after || after.ino !== before.ino || after.dev !== before.dev) return failed('outside')
    return { ok: true, value: entries }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOTDIR') return failed('not_file')
    return failed(code === 'EACCES' || code === 'EPERM' ? 'unreadable' : 'outside')
  }
}

/**
 * True when `path` names `location` or anything below it, by any alias of the folders
 * above it, whatever `location` itself is now (a real folder, missing, or a symlink to
 * somewhere else). `location` is a reserved place given as its parent's resolved path
 * plus its name. Each prefix of `path` counts as `location` when its parent resolves to
 * `location`'s parent and its name matches, or when it is the same directory entry
 * (device and inode, without following a symlink there), which also covers another
 * spelling on a case-insensitive disk. A path that resolves into `location` counts too.
 */
export async function atOrUnder(path: string, location: string): Promise<boolean> {
  let current = resolve(path)
  const real = await realpath(current).catch(() => null)
  if (real && insideResolved(real, location)) return true
  const reserved = await lstat(location).catch(() => null)
  for (;;) {
    const parent = dirname(current)
    if (parent === current) return false
    const realParent = await realpath(parent).catch(() => null)
    if (realParent && join(realParent, basename(current)) === location) return true
    if (reserved) {
      const entry = await lstat(current).catch(() => null)
      if (entry && entry.dev === reserved.dev && entry.ino === reserved.ino) return true
    }
    current = parent
  }
}
