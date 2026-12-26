import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'
import * as v from 'valibot'

import {
  createIndexedDBFontStore,
  type IndexedDBFontStore,
  type WebFontStore
} from '@open-pencil/core/text'

import {
  readCacheBytes,
  readCacheText,
  removeCachePrefix,
  writeCacheBytes,
  writeCacheText
} from '@/app/cache'
import { cacheFolderUsage } from '@/app/cache/usage'
import { isTauri } from '@/app/tauri/env'

export interface DownloadedFontCacheSummary {
  count: number
  byteLength: number
  updatedAt: number | null
}

/** Clearing removes the whole root, so stores left by older formats go with it. */
const CACHE_ROOT = 'font-cache'
const CACHE_DIR = `${CACHE_ROOT}/v2`
const FILE_DIR = `${CACHE_DIR}/files`
const METADATA_DIR = `${CACHE_DIR}/metadata`
/** Core's keys for font files end in a digest of the URL already, which names the file. */
const FILE_KEY = 'fonts:files:'

const storedJSONSchema = v.pipe(v.string(), v.parseJson())

function metadataPath(key: string): string {
  return `${METADATA_DIR}/${bytesToHex(sha256(utf8ToBytes(key)))}`
}

function filePath(key: string): string {
  return key.startsWith(FILE_KEY)
    ? `${FILE_DIR}/${key.slice(FILE_KEY.length)}`
    : `${FILE_DIR}/${bytesToHex(sha256(utf8ToBytes(key)))}`
}

/** Font files on disk and provider answers beside them, under the app's cache folder. */
function createTauriWebFontStore(): WebFontStore {
  return {
    async getItem(key) {
      const text = await readCacheText(metadataPath(key))
      if (text === null) return null
      const parsed = v.safeParse(storedJSONSchema, text)
      return parsed.success ? parsed.output : null
    },
    setItem: (key, value) => writeCacheText(metadataPath(key), JSON.stringify(value)),
    getItemRaw: (key) => readCacheBytes(filePath(key)),
    setItemRaw: (key, value) => writeCacheBytes(filePath(key), value.slice().buffer)
  }
}

let browserStore: IndexedDBFontStore | null | undefined

/** The page's IndexedDB keeps fonts in a browser; none where it is missing. */
function browserWebFontStore(): IndexedDBFontStore | null {
  if (browserStore !== undefined) return browserStore
  if (typeof indexedDB === 'undefined') return (browserStore = null)
  try {
    browserStore = createIndexedDBFontStore()
  } catch (error) {
    console.warn('[fonts] Downloaded fonts are kept for this session only:', error)
    browserStore = null
  }
  return browserStore
}

/** Whether downloaded fonts outlast the session here: always on desktop, with IndexedDB in a page. */
export function keepsDownloadedFonts(): boolean {
  return isTauri() || browserWebFontStore() !== null
}

/** Whether this browser can be asked to keep its stored data, which a script cannot give back. */
function canAskToKeep(): boolean {
  return (
    !isTauri() &&
    browserWebFontStore() !== null &&
    typeof navigator !== 'undefined' &&
    'storage' in navigator &&
    'persist' in navigator.storage
  )
}

/**
 * Whether the browser keeps downloaded fonts when storage runs low; null where it cannot be
 * asked, as on desktop, whose files it never removes.
 */
export async function downloadedFontsKept(): Promise<boolean | null> {
  return canAskToKeep() ? navigator.storage.persisted() : null
}

/** Asks the browser to keep downloaded fonts, which Firefox asks the user; whether it agreed. */
export async function keepDownloadedFonts(): Promise<boolean> {
  return canAskToKeep() ? navigator.storage.persist() : false
}

/** The store the app's font manager keeps downloads in, for this host. */
export function appWebFontStore(): WebFontStore | null {
  return isTauri() ? createTauriWebFontStore() : browserWebFontStore()
}

/** Downloaded font files: what the font settings list as the downloaded cache. */
export async function downloadedFontCacheSummary(): Promise<DownloadedFontCacheSummary> {
  if (!isTauri()) {
    const usage = (await browserWebFontStore()?.usage()) ?? { files: 0, bytes: 0 }
    return { count: usage.files, byteLength: usage.bytes, updatedAt: null }
  }
  const usage = await cacheFolderUsage(FILE_DIR)
  return { count: usage.files, byteLength: usage.bytes, updatedAt: usage.updatedAt }
}

export async function clearDownloadedFontCache(): Promise<void> {
  if (!isTauri()) {
    await browserWebFontStore()?.clear()
    return
  }
  await removeCachePrefix(CACHE_ROOT)
}
