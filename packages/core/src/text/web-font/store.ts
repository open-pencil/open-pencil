import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'

import type { WebFontStore } from '#core/text/font/sources'
import { sfntFont } from '#core/text/font/woff2'
import type { WebFontFetch } from '#core/text/web-font/resolver'

/** Where Core keeps unifont's entries in a store: its keys as they are, under `fonts:meta:`. */
export function webFontMetadataKey(key: string): string {
  return `fonts:meta:${key}`
}

/**
 * Where Core keeps a font file in a store: a digest of its URL, since a key-value store may read
 * a URL's `/`, `:` and query as structure.
 */
export function webFontFileKey(url: string): string {
  return `fonts:files:${bytesToHex(sha256(utf8ToBytes(url)))}`
}

function fontBytes(value: unknown): ArrayBuffer | null {
  if (value instanceof ArrayBuffer) return value
  if (!ArrayBuffer.isView(value)) return null
  return new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice().buffer
}

/**
 * The font file at `url` from `store`, or downloaded with `download` and kept there. Storing is
 * off the load's path, and a store that fails only costs another download.
 */
export async function storedFontFile(
  store: WebFontStore | null,
  url: string,
  init: RequestInit | undefined,
  download: WebFontFetch
): Promise<ArrayBuffer | null> {
  const key = webFontFileKey(url)
  const stored = await store?.getItemRaw(key).then(fontBytes, (error: unknown) => {
    console.warn(`[fonts] Could not read the stored font file ${url}:`, error)
    return null
  })
  if (stored) return stored
  const response = await download(url, init)
  if (!response.ok) return null
  const file = await sfntFont(await response.arrayBuffer())
  void store?.setItemRaw(key, new Uint8Array(file)).catch((error: unknown) => {
    console.warn(`[fonts] Could not store the font file ${url}:`, error)
  })
  return file
}
