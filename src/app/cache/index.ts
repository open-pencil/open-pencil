import { BaseDirectory, readFile, mkdir, writeFile, remove, rename } from '@tauri-apps/plugin-fs'
import { dirname } from 'pathe'
import * as v from 'valibot'

import { randomHex } from '@open-pencil/std/random'

import { isTauri } from '@/app/tauri/env'

/** The app's cache folder under AppLocalData on desktop. */
export const APP_CACHE_DIR = 'cache/v1'
const STORAGE_PREFIX = 'open-pencil:cache:v1:'

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

function isStorageAvailable() {
  return 'window' in globalThis && !!window.localStorage
}

/** Where a cache key lives under AppLocalData: each segment encoded, as every reader and writer uses. */
export function cachePath(key: string) {
  return `${APP_CACHE_DIR}/${key.split('/').map(encodeURIComponent).join('/')}`
}

function cacheDirectoryPath(key: string) {
  return dirname(cachePath(key))
}

/** Writes through a temporary file, so a reader never meets one cut short by a crash. */
async function writeCacheFile(key: string, data: Uint8Array): Promise<void> {
  const options = { baseDir: BaseDirectory.AppLocalData }
  await mkdir(cacheDirectoryPath(key), { ...options, recursive: true })
  const temporary = `${cachePath(key)}.${randomHex(8)}.tmp`
  try {
    await writeFile(temporary, data, options)
    await rename(temporary, cachePath(key), {
      oldPathBaseDir: BaseDirectory.AppLocalData,
      newPathBaseDir: BaseDirectory.AppLocalData
    })
  } catch (error) {
    await remove(temporary, options).catch(() => undefined)
    throw error
  }
}

function storageKey(key: string) {
  return `${STORAGE_PREFIX}${key}`
}

function removeStorageEntriesWithPrefix(prefix: string): void {
  if (!isStorageAvailable()) return
  for (let i = window.localStorage.length - 1; i >= 0; i--) {
    const key = window.localStorage.key(i)
    if (key?.startsWith(storageKey(prefix))) window.localStorage.removeItem(key)
  }
}

export async function readCacheText(key: string): Promise<string | null> {
  if (isTauri()) {
    try {
      return textDecoder.decode(
        await readFile(cachePath(key), { baseDir: BaseDirectory.AppLocalData })
      )
    } catch {
      return null
    }
  }

  if (!isStorageAvailable()) return null
  return window.localStorage.getItem(storageKey(key))
}

export async function writeCacheText(key: string, value: string): Promise<void> {
  if (isTauri()) {
    await writeCacheFile(key, textEncoder.encode(value))
    return
  }

  if (!isStorageAvailable()) return
  window.localStorage.setItem(storageKey(key), value)
}

export async function removeCacheEntry(key: string): Promise<void> {
  if (isTauri()) {
    try {
      await remove(cachePath(key), { baseDir: BaseDirectory.AppLocalData })
    } catch (error) {
      console.warn(`Cache delete skipped for "${key}":`, error)
    }
    return
  }

  if (!isStorageAvailable()) return
  window.localStorage.removeItem(storageKey(key))
}

export async function readCacheBytes(key: string): Promise<ArrayBuffer | null> {
  if (!isTauri()) return null

  try {
    const data = await readFile(cachePath(key), { baseDir: BaseDirectory.AppLocalData })
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
  } catch {
    return null
  }
}

export async function writeCacheBytes(key: string, value: ArrayBuffer): Promise<void> {
  if (!isTauri()) return

  await writeCacheFile(key, new Uint8Array(value))
}

export async function removeCachePrefix(prefix: string): Promise<void> {
  if (isTauri()) {
    try {
      await remove(cachePath(prefix), { baseDir: BaseDirectory.AppLocalData, recursive: true })
    } catch (error) {
      console.warn(`Cache prefix delete skipped for "${prefix}":`, error)
    }
    return
  }

  removeStorageEntriesWithPrefix(prefix)
}

const cacheEnvelopeSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({ updatedAt: v.number(), value: v.unknown() })
)

/**
 * Read a JSON value written by `writeCacheJSON`. A missing, expired, malformed or
 * mismatched entry reads as null, so callers refetch instead of trusting stale shapes.
 */
export async function readCacheJSON<TSchema extends v.GenericSchema>(
  key: string,
  schema: TSchema,
  maxAgeMs?: number
): Promise<v.InferOutput<TSchema> | null> {
  const raw = await readCacheText(key)
  if (!raw) return null

  const envelope = v.safeParse(cacheEnvelopeSchema, raw)
  if (!envelope.success) return null
  if (maxAgeMs !== undefined && Date.now() - envelope.output.updatedAt > maxAgeMs) return null
  const value = v.safeParse(schema, envelope.output.value)
  return value.success ? value.output : null
}

export async function writeCacheJSON(key: string, value: unknown): Promise<void> {
  await writeCacheText(key, JSON.stringify({ updatedAt: Date.now(), value }))
}
