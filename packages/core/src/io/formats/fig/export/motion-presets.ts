import type { FigSlotContent } from '@open-pencil/fig'
import { mapBlobIndices, referencedMotionPresets } from '@open-pencil/fig/node-change'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { GUID } from '@open-pencil/scene-graph/primitives'

/**
 * The saved motion presets the written layers still apply, placed on the internal canvas: the
 * instances with their settings and the definitions Figma hosts, as the file kept them. The blobs
 * they cite are appended to `blobs`.
 */
export function savedMotionPresetsFor(
  written: readonly NodeChange[],
  saved: FigSlotContent,
  canvas: GUID,
  position: () => string,
  blobs: Uint8Array[]
): NodeChange[] {
  const cited = new Map<number, number>()
  const cite = (index: number) => {
    const known = cited.get(index)
    if (known !== undefined) return known
    cited.set(index, blobs.length)
    blobs.push(saved.blobs[index] ?? new Uint8Array())
    return blobs.length - 1
  }
  return referencedMotionPresets(written, saved.records).map((record) => ({
    ...mapBlobIndices(record, cite),
    parentIndex: { guid: canvas, position: position() }
  }))
}
