import type { RenderOverlays } from '#core/canvas/renderer/types'
import type { EditorState } from '#core/editor/types'
import type { EditorProfile } from '#core/editor/views/types'

/** What the selection shows around itself: its size, and the handles the tool in use offers. */
export function selectionHandles(
  state: EditorState,
  profile: EditorProfile
): Pick<
  RenderOverlays,
  'showSizeLabels' | 'rotationHandle' | 'shapeHandleHover' | 'quickAddHandles' | 'quickAddHover'
> {
  return {
    showSizeLabels: state.showSizeLabels && profile.sizeLabels,
    // The Scale tool only scales.
    rotationHandle: profile.rotationHandle && state.activeTool !== 'SCALE',
    shapeHandleHover: state.shapeHandleHover,
    quickAddHandles: profile.quickAddHandles && state.activeTool === 'SELECT',
    quickAddHover: state.quickAddHover
  }
}
