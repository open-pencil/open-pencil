import { omit, pick } from 'es-toolkit'

import type { Editor, ImageCropEdit } from '@open-pencil/core'
import type { Fill } from '@open-pencil/scene-graph'

type Crop = Pick<Fill, 'imageScaleMode' | 'imageTransform'>

/** How a paint places its image, to put back when a drag comes to nothing. */
export function cropOf(paint: Fill): Crop {
  return structuredClone(pick(paint, ['imageScaleMode', 'imageTransform']))
}

/**
 * The layer's paints as they are now with the cropped one placed by `crop`. An image that replaced
 * it during a drag, such as a collaborator's, keeps its own placement.
 */
export function paintsWithCrop(editor: Editor, edit: ImageCropEdit, crop: Crop) {
  const paints: Fill[] = editor.graph.getNode(edit.nodeId)?.[edit.paint] ?? []
  return {
    [edit.paint]: paints.map((paint, index) =>
      index === edit.index && paint.imageHash === edit.imageHash
        ? { ...omit(paint, ['imageScaleMode', 'imageTransform']), ...crop }
        : paint
    )
  }
}
