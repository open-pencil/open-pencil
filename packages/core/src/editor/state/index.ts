import type { EditorState } from '#core/editor/types'

import { createDefaultEditorSharedState } from './shared'
import { createDefaultEditorViewState } from './view'

export function createDefaultEditorState(pageId: string): EditorState {
  return {
    ...createDefaultEditorSharedState(),
    ...createDefaultEditorViewState(pageId)
  }
}

/** Closes every paint or effect edit whose handles the canvas shows: gradient, blur, shader, mesh. */
export function endPaintEdits(state: EditorState): void {
  state.gradientEdit = null
  state.blurRampEdit = null
  state.shaderEdit = null
  state.meshEdit = null
}
