import { bytesToHex } from '@noble/hashes/utils.js'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

import type { FigBlobTable } from '../node-change/blobs'
import { forEachImageReference, nameImagesForFigma } from '../node-change/images'

/**
 * Clipboard recipients cannot fetch images from an OpenPencil source file, so the images the
 * pasted records use travel with them as blobs, each once, under the name Figma reads them by.
 */
export function embedClipboardImages(
  changes: NodeChange[],
  blobs: FigBlobTable,
  images: ReadonlyMap<string, Uint8Array>
): void {
  const names = nameImagesForFigma(changes, images)
  const bytesByName = new Map<string, Uint8Array>()
  for (const [name, bytes] of images) bytesByName.set(names.get(name) ?? name, bytes)
  forEachImageReference(changes, (image) => {
    if (image.hash === undefined) return
    const name = typeof image.hash === 'string' ? image.hash : bytesToHex(image.hash)
    const bytes = bytesByName.get(name)
    if (bytes) image.dataBlob = blobs.add(bytes)
  })
}
