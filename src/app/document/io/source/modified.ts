import { stat } from '@tauri-apps/plugin-fs'

import { isTauri } from '@/app/tauri/env'

export interface SourceFile {
  path?: string | null
  handle?: FileSystemFileHandle | null
}

/**
 * When the file was last changed, in milliseconds; null when it is gone or cannot be read, as a
 * browser handle without permission. A browser's path is a URL, which has no time to read.
 */
export async function readFileModified({ path, handle }: SourceFile): Promise<number | null> {
  try {
    if (path && isTauri()) return (await stat(path)).mtime?.getTime() ?? null
    if (handle) return (await handle.getFile()).lastModified
  } catch {
    return null
  }
  return null
}

/** What an autosave that left its file alone says. */
export const AUTOSAVE_PAUSED =
  "The file changed since this document read it, or its time can't be read; automatic saving is paused."

/** A save found its file changed by another program since the document read or wrote it, and left it. */
export class FileChangedOnDiskError extends Error {
  /** `modified` is the time the save found the file changed at. */
  constructor(
    readonly modified: number | null = null,
    message = 'Another program changed the file since this document read it; nothing was saved. Save to another path, or save in the app, which asks which version to keep.'
  ) {
    super(message)
    this.name = 'FileChangedOnDiskError'
  }
}
