import { stat } from '@tauri-apps/plugin-fs'

import type { DocumentSourceIdentity } from '@/app/document/io/types'
import { isTauri } from '@/app/tauri/env'

/**
 * When the file was last changed, in milliseconds; null when it is gone or cannot be read, as a
 * browser handle without permission. A browser's path is a URL, which has no time to read.
 */
export async function readFileModified({
  path,
  handle
}: DocumentSourceIdentity): Promise<number | null> {
  try {
    if (path && isTauri()) return (await stat(path)).mtime?.getTime() ?? null
    if (handle) return (await handle.getFile()).lastModified
  } catch {
    return null
  }
  return null
}
