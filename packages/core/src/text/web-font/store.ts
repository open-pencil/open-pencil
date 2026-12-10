import type { WebFontStore } from '#core/text/font/sources'
import { sfntFont } from '#core/text/font/woff2'
import type { WebFontFetch } from '#core/text/web-font/resolver'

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
  const stored = await store?.readFile(url).catch((error: unknown) => {
    console.warn(`[fonts] Could not read the stored font file ${url}:`, error)
    return null
  })
  if (stored) return stored
  const response = await download(url, init)
  if (!response.ok) return null
  const file = await sfntFont(await response.arrayBuffer())
  void store?.writeFile(url, file).catch((error: unknown) => {
    console.warn(`[fonts] Could not store the font file ${url}:`, error)
  })
  return file
}
