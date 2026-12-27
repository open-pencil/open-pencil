import { hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js'

import type { FigImageEntry } from '.'

/** The name of an image Figma or OpenPencil stores: the hex of a 20-byte hash. */
const IMAGE_NAME = /^images\/([0-9a-f]{40})$/

interface Citation {
  entry: FigImageEntry
  bytes: Uint8Array
}

function startsWithAt(data: Uint8Array, offset: number, bytes: Uint8Array): boolean {
  if (offset + bytes.length > data.length) return false
  for (let index = 0; index < bytes.length; index++)
    if (data[offset + index] !== bytes[index]) return false
  return true
}

/**
 * The images the encoded document data names, in their order. Paints hold a name as its 20 bytes,
 * and plugin data, such as a Lottie frame's source file or a published library's images, as text.
 * Both are looked for in the data itself rather than in the records' fields, so an image stays
 * while anything names it: a record on a page not loaded yet, or a field OpenPencil does not read.
 * An image under any other kind of name is kept, as nothing tells how the document would name it.
 */
export function citedImages(
  images: readonly FigImageEntry[],
  kiwiData: Uint8Array
): FigImageEntry[] {
  const cited = new Set<FigImageEntry>()
  // By the first two bytes of a citation, so most offsets are passed over with one lookup.
  const byPrefix = new Map<number, Citation[]>()
  const prefixes = new Uint8Array(0x10000)
  let missing = 0
  for (const entry of images) {
    const name = IMAGE_NAME.exec(entry.name)?.[1]
    if (!name) {
      cited.add(entry)
      continue
    }
    missing++
    for (const bytes of [hexToBytes(name), utf8ToBytes(name)]) {
      const prefix = (bytes[0] << 8) | bytes[1]
      const citations = byPrefix.get(prefix)
      if (citations) citations.push({ entry, bytes })
      else byPrefix.set(prefix, [{ entry, bytes }])
      prefixes[prefix] = 1
    }
  }
  for (let offset = 0; missing > 0 && offset + 1 < kiwiData.length; offset++) {
    const prefix = (kiwiData[offset] << 8) | kiwiData[offset + 1]
    if (prefixes[prefix] === 0) continue
    for (const { entry, bytes } of byPrefix.get(prefix) ?? []) {
      if (cited.has(entry) || !startsWithAt(kiwiData, offset, bytes)) continue
      cited.add(entry)
      missing--
    }
  }
  return images.filter((entry) => cited.has(entry))
}
