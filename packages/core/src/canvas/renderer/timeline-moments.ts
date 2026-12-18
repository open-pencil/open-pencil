import type { SceneGraph } from '@open-pencil/scene-graph'

import { drawnAsFile } from '#core/canvas/lottie/frames'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import type { EditorState } from '#core/editor/types'
import { previewMoments, previewPage, previewSeconds } from '#core/editor/views/preview'
import type { EditorProfile } from '#core/editor/views/types'
import { motionAtMoments, motionAtPlayhead, type MotionView } from '#core/geometry/motion'

/**
 * How the canvas draws the timelines that play: the layers' motion, and where each timeline is,
 * which a file a layer plays seeks to. The Motion timeline draws its frame at the playhead;
 * preview plays every frame's timeline at once, each at its own moment.
 */
export function playingTimelines(
  r: SkiaRenderer,
  graph: SceneGraph,
  state: EditorState,
  live: EditorProfile['live']
): { motion?: MotionView; moments?: ReadonlyMap<string, number> } {
  if (state.motionPlayhead)
    return {
      motion: motionAtPlayhead(graph, {
        ...state.motionPlayhead,
        sceneVersion: state.sceneVersion
      }),
      moments: new Map([[state.motionPlayhead.frameId, state.motionPlayhead.time]])
    }
  if (!live) return {}
  const at = previewMoments(graph, previewPage(graph, state).frames, live.motion, previewSeconds())
  return {
    // A Lottie frame drawn as its file moves none of its layers on screen.
    motion: motionAtMoments(
      graph,
      at.filter(({ frameId }) => !drawnAsFile(r, graph, frameId))
    ),
    moments: new Map(at.map(({ frameId, time }) => [frameId, time]))
  }
}
