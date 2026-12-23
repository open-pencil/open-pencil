import { chmod, lstat, open, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

import { randomHex } from '@open-pencil/std/random'

export interface AtomicWriteOptions {
  /** The file's mode; an existing file otherwise keeps its own, and a new one gets the default. */
  mode?: number
  /**
   * What a symlink at `path` gets. `replace`, the default, puts the new file where the link was,
   * as a rename does, so a file kept under a root is never written outside it through a planted
   * link. `follow` writes the file the link points at, as a document saved in place should.
   */
  symlink?: 'follow' | 'replace'
  /** Runs just before the file is replaced; what it throws leaves the old file as it is. */
  beforeReplace?: () => Promise<void>
}

/** Whether `error` is a system error with one of `codes`, such as `ENOENT`. */
export function hasErrorCode(error: unknown, ...codes: string[]): boolean {
  return error instanceof Error && 'code' in error && codes.includes(String(error.code))
}

/** The file `path` leads to through its links, or `path` itself when nothing is there. */
export async function resolveFileTarget(path: string): Promise<string> {
  try {
    return await realpath(path)
  } catch (error) {
    if (hasErrorCode(error, 'ENOENT')) return path
    throw error
  }
}

/** The mode of the regular file at `path`, which a symlink or a missing file does not have. */
async function fileMode(path: string): Promise<number | undefined> {
  try {
    const stats = await lstat(path)
    return stats.isFile() ? stats.mode & 0o7777 : undefined
  } catch (error) {
    if (hasErrorCode(error, 'ENOENT')) return undefined
    throw error
  }
}

/**
 * Writes `data` to `path` all at once: into a new file beside it, which then replaces it, so a
 * reader never sees half a file and a failed write leaves the old one. An existing file in a
 * directory that takes no new files is written in place, as it could be before.
 */
export async function writeFileAtomic(
  path: string,
  data: string | Uint8Array,
  options: AtomicWriteOptions = {}
): Promise<void> {
  const target = options.symlink === 'follow' ? await resolveFileTarget(path) : path
  const existing = await fileMode(target)
  const mode = options.mode ?? existing
  const temporary = join(dirname(target), `.${basename(target)}.${randomHex(8)}.tmp`)
  let handle
  try {
    handle = await open(temporary, 'wx', mode ?? 0o666)
  } catch (error) {
    if (existing === undefined || !hasErrorCode(error, 'EACCES', 'EPERM')) throw error
    await options.beforeReplace?.()
    await writeFile(target, data)
    return
  }
  try {
    try {
      await handle.writeFile(data)
      // The mode `open` takes is masked by the umask; the file keeps the one it had.
      if (mode !== undefined) await chmod(temporary, mode)
      await handle.sync()
    } finally {
      await handle.close()
    }
    await options.beforeReplace?.()
    await rename(temporary, target)
  } catch (error) {
    await unlink(temporary).catch(() => undefined)
    throw error
  }
}
