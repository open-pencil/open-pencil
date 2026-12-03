import type { SceneGraph } from '@open-pencil/scene-graph'
import { animatesUnder, motionTimeline } from '@open-pencil/scene-graph/motion'

import { motionAtMoments, type MotionView } from '#core/geometry/motion'
import { timelinePosition } from '#core/present/player'

import type { PreviewMotion } from './types'

/** Seconds on a clock that only moves forwards, as preview's timelines run on. */
export function previewSeconds(): number {
  return performance.now() / 1000
}

/** The frames on a page whose timelines move something: its top-level layers that animate. */
export function previewFrames(graph: SceneGraph, pageId: string): string[] {
  return graph
    .getChildren(pageId)
    .filter((node) => animatesUnder(graph, node.id))
    .map((node) => node.id)
}

/**
 * Where a frame's timeline is on preview's clock at `now`: run for as long as preview has played,
 * starting over when it loops; one that waits to be started stays at its start until preview is
 * restarted.
 */
export function previewTimelineTime(
  graph: SceneGraph,
  frameId: string,
  motion: PreviewMotion,
  now: number
): number {
  const frame = graph.getNode(frameId)
  if (!frame) return 0
  const timeline = motionTimeline(frame)
  if (!timeline.autoplay && !motion.started) return 0
  const elapsed = (motion.pausedAt ?? now) - motion.startedAt
  return timelinePosition({ ...timeline, autoplay: true }, elapsed)
}

/** How preview draws a page's animated frames at `now`, each at its own timeline's moment. */
export function previewMotionAt(
  graph: SceneGraph,
  pageId: string,
  motion: PreviewMotion,
  now: number
): MotionView {
  return motionAtMoments(
    graph,
    previewFrames(graph, pageId).map((frameId) => ({
      frameId,
      time: previewTimelineTime(graph, frameId, motion, now)
    }))
  )
}
