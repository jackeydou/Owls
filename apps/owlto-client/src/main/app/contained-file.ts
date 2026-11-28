import { constants } from 'node:fs'
import { type FileHandle, open, realpath, stat } from 'node:fs/promises'
import { sep } from 'node:path'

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
 * Opens a regular file for reading only if the file actually opened lies inside `root`, a
 * resolved folder path. This is the one boundary check every reader of files a worker or
 * a message points at goes through:
 *
 * 1. The file is opened first, non-blocking, so a FIFO or device cannot hang the caller
 *    before any check runs (O_NONBLOCK has no effect on a regular file's reads).
 * 2. The open handle must be a regular file.
 * 3. The path is resolved and must be inside `root` (and not `root` itself).
 * 4. The resolved path must name the very file that is open: same device and inode.
 *
 * Callers read from the returned handle, never the path again, so a symlink swapped in
 * after the check cannot redirect what is read. The caller closes the handle.
 */
export async function openContained(path: string, root: string): Promise<ContainedFile | null> {
  const handle = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0)).catch(
    () => null
  )
  if (!handle) return null
  try {
    const opened = await handle.stat()
    if (!opened.isFile()) throw new Error('not a regular file')
    const real = await realpath(path)
    if (real === root || !insideResolved(real, root)) throw new Error('outside')
    const named = await stat(real)
    if (named.ino !== opened.ino || named.dev !== opened.dev) throw new Error('changed')
    return { handle, real, size: opened.size }
  } catch {
    await handle.close().catch(() => {})
    return null
  }
}

/** The first `bytes` of an opened file, read from its handle. */
export async function readOpened(file: ContainedFile, bytes: number): Promise<Buffer> {
  const length = Math.max(0, Math.min(bytes, file.size))
  const buffer = Buffer.alloc(length)
  const { bytesRead } = await file.handle.read(buffer, 0, length, 0)
  return buffer.subarray(0, bytesRead)
}
