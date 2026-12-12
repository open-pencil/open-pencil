import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'

import { untilAborted } from '@open-pencil/std/timing'

import type { WebFontStore } from '#core/text/font/sources'
import { sfntFont } from '#core/text/font/woff2'
import type { WebFontFetch } from '#core/text/web-font/resolver'

/** Where Core keeps unifont's entries in a store: its keys as they are, under `fonts:meta:`. */
export function webFontMetadataKey(key: string): string {
  return `fonts:meta:${key}`
}

/**
 * Set once a provider's answers are stored, so reading from the store alone skips providers it
 * holds nothing of, which unifont would report as failing to start.
 */
export function webFontProviderKey(provider: string): string {
  return `fonts:providers:${provider}`
}

/**
 * Those of `providers` whose answers `store` holds; a store that fails to say holds none.
 * `signal` cancels the wait.
 */
export async function storedProviders<T extends string>(
  store: WebFontStore,
  providers: readonly T[],
  signal?: AbortSignal
): Promise<T[]> {
  const reads = Promise.all(
    providers.map((provider) =>
      store.getItem(webFontProviderKey(provider)).then(Boolean, () => false)
    )
  )
  const held = signal ? await untilAborted(reads, signal) : await reads
  return providers.filter((_, index) => held[index])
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
 * The font file at `url` from `store`, or downloaded with `download` and kept there; with no
 * `download`, only what the store holds. Storing is off the load's path, and a store that fails
 * only costs another download. `signal` cancels the wait on either.
 */
export async function storedFontFile(
  store: WebFontStore | null,
  url: string,
  init: RequestInit | undefined,
  download: WebFontFetch | null,
  signal?: AbortSignal
): Promise<ArrayBuffer | null> {
  const key = webFontFileKey(url)
  const read = store?.getItemRaw(key).then(fontBytes, (error: unknown) => {
    console.warn(`[fonts] Could not read the stored font file ${url}:`, error)
    return null
  })
  const stored = read && signal ? await untilAborted(read, signal) : await read
  if (stored) return stored
  if (!download) return null
  const response = await download(url, init)
  if (!response.ok) return null
  const file = await sfntFont(await response.arrayBuffer())
  void store?.setItemRaw(key, new Uint8Array(file)).catch((error: unknown) => {
    console.warn(`[fonts] Could not store the font file ${url}:`, error)
  })
  return file
}
