import type {
  BlurRampEdit,
  EditorState,
  GradientEdit,
  ImageCropEdit,
  MeshEdit,
  ShaderEdit
} from '#core/editor/types'

import { createDefaultEditorSharedState } from './shared'
import { createDefaultEditorViewState } from './view'

export function createDefaultEditorState(pageId: string): EditorState {
  return {
    ...createDefaultEditorSharedState(),
    ...createDefaultEditorViewState(pageId)
  }
}

/** Closes every paint or effect edit whose handles the canvas shows. */
export function endPaintEdits(state: EditorState): void {
  state.gradientEdit = null
  state.blurRampEdit = null
  state.shaderEdit = null
  state.meshEdit = null
  state.imageCropEdit = null
}

type PaintEditActivation =
  | { kind: 'gradient'; edit: GradientEdit }
  | { kind: 'blur-ramp'; edit: BlurRampEdit }
  | { kind: 'shader'; edit: ShaderEdit }
  | { kind: 'mesh'; edit: MeshEdit }
  | { kind: 'image-crop'; edit: ImageCropEdit }

/** Activates one exclusive paint/effect handle mode after closing every other one. */
export function activatePaintEdit(state: EditorState, activation: PaintEditActivation): void {
  endPaintEdits(state)
  switch (activation.kind) {
    case 'gradient':
      state.gradientEdit = activation.edit
      break
    case 'blur-ramp':
      state.blurRampEdit = activation.edit
      break
    case 'shader':
      state.shaderEdit = activation.edit
      break
    case 'mesh':
      state.meshEdit = activation.edit
      break
    case 'image-crop':
      state.imageCropEdit = activation.edit
      break
  }
}
