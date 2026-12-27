import { BaseDirectory, exists, readDir, remove, stat } from '@tauri-apps/plugin-fs'

import { APP_CACHE_DIR, cachePath } from '@/app/cache'
import { isTauri } from '@/app/tauri/env'

/** The files under one folder of the cache, their total size, and when the newest changed. */
export interface CacheAreaUsage {
  files: number
  bytes: number
  updatedAt: number | null
}

/** What the desktop cache holds, by what put it there. */
export interface CacheUsage {
  fonts: CacheAreaUsage
  previews: CacheAreaUsage
  other: CacheAreaUsage
}

const AREAS: Partial<Record<string, keyof CacheUsage>> = {
  'font-cache': 'fonts',
  'recent-file-thumbnails': 'previews'
}

const options = { baseDir: BaseDirectory.AppLocalData }

function emptyArea(): CacheAreaUsage {
  return { files: 0, bytes: 0, updatedAt: null }
}

/** A folder's entries; none for a folder not made yet, while any other failure stays one. */
async function listFolder(path: string) {
  if (!(await exists(path, options))) return []
  return readDir(path, options)
}

type FolderEntry = Awaited<ReturnType<typeof readDir>>[number]

async function addEntry(usage: CacheAreaUsage, path: string, entry: FolderEntry): Promise<void> {
  if (entry.isDirectory) {
    for (const child of await listFolder(path)) {
      await addEntry(usage, `${path}/${child.name}`, child)
    }
    return
  }
  if (!entry.isFile) return
  // A write renames its temporary file into place, so a file listed may be gone by now.
  const info = await stat(path, options).catch(async (error: unknown) => {
    if (await exists(path, options)) throw error
    return null
  })
  if (!info) return
  usage.files++
  usage.bytes += info.size
  const changed = info.mtime?.getTime() ?? null
  if (changed !== null && (usage.updatedAt === null || changed > usage.updatedAt)) {
    usage.updatedAt = changed
  }
}

/** Walks the cache folder; null outside the desktop app, which keeps no cache files. */
export async function cacheUsage(): Promise<CacheUsage | null> {
  if (!isTauri()) return null
  const usage: CacheUsage = { fonts: emptyArea(), previews: emptyArea(), other: emptyArea() }
  for (const entry of await listFolder(APP_CACHE_DIR)) {
    const area = usage[AREAS[decodeURIComponent(entry.name)] ?? 'other']
    await addEntry(area, `${APP_CACHE_DIR}/${entry.name}`, entry)
  }
  return usage
}

/** The files under one folder of the cache, such as `font-cache/v2/files`. */
export async function cacheFolderUsage(folder: string): Promise<CacheAreaUsage> {
  const usage = emptyArea()
  if (!isTauri()) return usage
  const path = cachePath(folder)
  for (const entry of await listFolder(path)) await addEntry(usage, `${path}/${entry.name}`, entry)
  return usage
}

/**
 * Removes every cached file; each owner downloads or rebuilds what it needs again. Waits for every
 * removal, then fails with the first that failed.
 */
export async function clearCache(): Promise<void> {
  if (!isTauri()) return
  const entries = await listFolder(APP_CACHE_DIR)
  const results = await Promise.allSettled(
    entries.map((entry) =>
      remove(`${APP_CACHE_DIR}/${entry.name}`, { ...options, recursive: true })
    )
  )
  const failed = results.find((result) => result.status === 'rejected')
  if (failed) throw failed.reason
}
