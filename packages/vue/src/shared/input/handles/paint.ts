import {
  editedBlurRamp,
  editedGradient,
  editedImageCrop,
  editedMesh,
  hasShaderHandles,
  type Editor
} from '@open-pencil/core'

/**
 * Whether an open gradient's, mesh's, blur's, or shader's handles replace the layer's selection
 * handles, which then do not respond.
 */
export function editsPaintHandles({ graph, state }: Editor): boolean {
  return (
    !!editedGradient(graph, state.gradientEdit) ||
    !!editedImageCrop(graph, state.imageCropEdit) ||
    !!editedMesh(graph, state.meshEdit) ||
    !!editedBlurRamp(graph, state.blurRampEdit) ||
    hasShaderHandles(graph, state.shaderEdit)
  )
}
