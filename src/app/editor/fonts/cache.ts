import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'
import * as v from 'valibot'

import type { WebFontStore } from '@open-pencil/core/text'

import {
  readCacheBytes,
  readCacheText,
  removeCachePrefix,
  writeCacheBytes,
  writeCacheText
} from '@/app/cache'
import { cacheFolderUsage } from '@/app/cache/usage'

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

const storedJSONSchema = v.pipe(v.string(), v.parseJson())

function digest(text: string): string {
  return bytesToHex(sha256(utf8ToBytes(text)))
}

/** Downloaded font files: what the font settings list as the downloaded cache. */
export async function downloadedFontCacheSummary(): Promise<DownloadedFontCacheSummary> {
  const usage = await cacheFolderUsage(FILE_DIR)
  return { count: usage.files, byteLength: usage.bytes, updatedAt: usage.updatedAt }
}

export async function clearDownloadedFontCache(): Promise<void> {
  await removeCachePrefix(CACHE_ROOT)
}

/** Font files by the URL they came from, and provider metadata by unifont's key. */
export function createTauriWebFontStore(): WebFontStore {
  return {
    async readMetadata(key) {
      const text = await readCacheText(`${METADATA_DIR}/${digest(key)}`)
      if (text === null) return null
      const parsed = v.safeParse(storedJSONSchema, text)
      return parsed.success ? parsed.output : null
    },
    writeMetadata: (key, value) =>
      writeCacheText(`${METADATA_DIR}/${digest(key)}`, JSON.stringify(value)),
    readFile: (url) => readCacheBytes(`${FILE_DIR}/${digest(url)}`),
    writeFile: (url, data) => writeCacheBytes(`${FILE_DIR}/${digest(url)}`, data)
  }
}
