import type { SceneGraph } from '@open-pencil/scene-graph'

import { drawnAsFile } from '#core/canvas/lottie/frames'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import type { LiveFrame } from '#core/editor/play/in-place'
import type { EditorState } from '#core/editor/types'
import { previewMoments, previewSeconds } from '#core/editor/views/preview'
import { motionAtMoments, motionAtPlayhead, type MotionView } from '#core/geometry/motion'

/**
 * How the canvas draws the timelines that play: the layers' motion, and where each timeline is,
 * which a file a layer plays seeks to. The Motion timeline draws its frame at the playhead;
 * preview plays every frame's timeline at once, and a frame played in place its own, each at its
 * own moment.
 */
export function playingTimelines(
  r: SkiaRenderer,
  graph: SceneGraph,
  state: EditorState,
  frames: readonly LiveFrame[]
): { motion?: MotionView; moments?: ReadonlyMap<string, number> } {
  const playhead = state.motionPlayhead
  // What is on the Motion timeline shows its playhead's moment, whatever else plays.
  const played = playhead
    ? frames.filter(({ frameId }) => !graph.isWithin(frameId, playhead.frameId))
    : frames
  const at = previewMoments(graph, played, previewSeconds())
  if (!playhead && at.length === 0) return {}
  // A Lottie frame drawn as its file moves none of its layers on screen.
  const moved = at.filter(({ frameId }) => !drawnAsFile(r, graph, frameId))
  const moments = new Map(at.map(({ frameId, time }) => [frameId, time]))
  if (!playhead) return { motion: motionAtMoments(graph, moved), moments }
  const scrubbed = motionAtPlayhead(graph, { ...playhead, sceneVersion: state.sceneVersion })
  moments.set(playhead.frameId, playhead.time)
  return {
    motion:
      moved.length === 0 ? scrubbed : new Map([...motionAtMoments(graph, moved), ...scrubbed]),
    moments
  }
}
