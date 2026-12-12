import { stat } from '@tauri-apps/plugin-fs'

import { isTauri } from '@/app/tauri/env'

/**
 * When the file was last changed, in milliseconds; null when it is gone or cannot be read, as a
 * browser handle without permission. A browser's path is a URL, which has no time to read.
 */
export async function readFileModified({
  path,
  handle
}: {
  path?: string | null
  handle?: FileSystemFileHandle | null
}): Promise<number | null> {
  try {
    if (path && isTauri()) return (await stat(path)).mtime?.getTime() ?? null
    if (handle) return (await handle.getFile()).lastModified
  } catch {
    return null
  }
  return null
}

/** An automatic save could not confirm its file is as the document read or wrote it, and left it. */
export class FileChangedOnDiskError extends Error {
  constructor() {
    super(
      "The file changed since this document read it, or its time can't be read; automatic saving is paused."
    )
    this.name = 'FileChangedOnDiskError'
  }
}
