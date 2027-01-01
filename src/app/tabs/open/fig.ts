import type { SceneGraph } from '@open-pencil/scene-graph'

import { readFigDocument } from '@/app/document/io/fig'
import { binaryBlob } from '@/app/storage/idb'

/** A `.fig` file named after its document, holding a copy of the bytes, or a Blob as it is. */
export function figFile(bytes: Uint8Array | Blob, name: string): File {
  return new File([binaryBlob(bytes)], `${name}.fig`, { type: 'application/octet-stream' })
}

/**
 * Reads a `.fig` file's bytes as a tab opens them, for an editor of its own such as an earlier
 * version's preview. The page it shows prepares its own fonts and layout.
 */
export function readFigBytes(
  bytes: Uint8Array,
  name: string,
  signal?: AbortSignal
): Promise<SceneGraph> {
  return readFigDocument(figFile(bytes, name), signal)
}
