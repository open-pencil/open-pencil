import { bytesToHex } from '@noble/hashes/utils.js'

import type { FigImageEntry } from '.'

/** The name of an image Figma or OpenPencil stores: the hex of a 20-byte hash. */
const IMAGE_NAME = /^images\/([0-9a-f]{40})$/
const HASH_BYTES = 20
const NAME_LENGTH = HASH_BYTES * 2

const isHexDigit = (byte: number) => (byte >= 48 && byte <= 57) || (byte >= 97 && byte <= 102)

/**
 * The images the encoded document data names. A paint holds a name as a Kiwi byte array, its length
 * and then its 20 bytes; plugin data, such as a Lottie frame's source file, holds it as text.
 * Looking in the data keeps images used on pages not loaded yet and in fields OpenPencil does not
 * read. An image under any other kind of name is kept.
 */
export function citedImages(
  images: readonly FigImageEntry[],
  kiwiData: Uint8Array
): FigImageEntry[] {
  const cited = new Set<string>()
  const text = new TextDecoder()
  let digits = 0
  for (let at = 0; at < kiwiData.length; at++) {
    const byte = kiwiData[at]
    if (byte === HASH_BYTES) cited.add(bytesToHex(kiwiData.subarray(at + 1, at + 1 + HASH_BYTES)))
    digits = isHexDigit(byte) ? digits + 1 : 0
    if (digits >= NAME_LENGTH)
      cited.add(text.decode(kiwiData.subarray(at + 1 - NAME_LENGTH, at + 1)))
  }
  return images.filter(({ name }) => {
    const hash = IMAGE_NAME.exec(name)?.[1]
    return !hash || cited.has(hash)
  })
}
