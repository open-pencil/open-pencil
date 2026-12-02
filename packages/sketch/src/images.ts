import type { SceneGraph } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'

import type { FileFormat } from './model'

/** The images a document's bitmaps and pattern fills name, stored in the graph once each. */
export interface SketchImages {
  /** The stored image's hash, or undefined when the archive does not have it. */
  hash(reference: FileFormat.FileRef | FileFormat.DataRef | undefined): string | undefined
}

export function createImageStore(
  graph: SceneGraph,
  files: ReadonlyMap<string, Uint8Array>
): SketchImages {
  const hashes = new Map<string, string | undefined>()
  return {
    hash(reference) {
      if (!reference) return undefined
      // Images a document keeps inline, as some plugins write them, are not read.
      if (reference._class !== 'MSJSONFileReference') return undefined
      const path = reference._ref
      if (hashes.has(path)) return hashes.get(path)
      const bytes = files.get(path) ?? files.get(`${path}.png`)
      const hash = bytes ? computeImageHash(bytes) : undefined
      if (bytes && hash) graph.images.set(hash, bytes)
      hashes.set(path, hash)
      return hash
    }
  }
}
