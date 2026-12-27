import { isValid, toUint8Array } from 'js-base64'

import type { SceneGraph } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'

import type { FileFormat } from './model'

/** The images a document's bitmaps and pattern fills name, stored in the graph once each. */
export interface SketchImages {
  /** The stored image's hash, or undefined when the archive does not have it. */
  hash(reference: FileFormat.FileRef | FileFormat.DataRef | undefined): string | undefined
}

/**
 * An image kept inline as Base64, as the clipboard and some plugins write one, or undefined when
 * its data is not Base64.
 */
function inlineBytes(reference: FileFormat.DataRef): Uint8Array | undefined {
  const data = reference.data._data
  return isValid(data) ? toUint8Array(data) : undefined
}

export function createImageStore(
  graph: SceneGraph,
  files: ReadonlyMap<string, Uint8Array>
): SketchImages {
  const hashes = new Map<string, string | undefined>()
  return {
    hash(reference) {
      if (!reference) return undefined
      const path = reference._ref
      if (hashes.has(path)) return hashes.get(path)
      const bytes =
        reference._class === 'MSJSONOriginalDataReference'
          ? inlineBytes(reference)
          : (files.get(path) ?? files.get(`${path}.png`))
      const hash = bytes ? computeImageHash(bytes) : undefined
      if (bytes && hash) graph.images.set(hash, bytes)
      hashes.set(path, hash)
      return hash
    }
  }
}
