import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { readLottie } from '@open-pencil/scene-graph/lottie'
import { animatesUnder, motionTimeline } from '@open-pencil/scene-graph/motion'

import { motionAtMoments, type MotionView } from '#core/geometry/motion'
import { timelinePosition } from '#core/present/player'

import type { PreviewMotion } from './types'

/** Seconds on a clock that only moves forwards, as preview's timelines run on. */
export function previewSeconds(): number {
  return performance.now() / 1000
}

/**
 * The frames on a page whose timelines move something: its top-level layers that animate, and
 * those holding a Lottie frame, whose file plays though its layers may have no tracks, as when
 * only a mask the import left out moves.
 */
export function previewFrames(graph: SceneGraph, pageId: string): string[] {
  return graph
    .getChildren(pageId)
    .filter((node) => animatesUnder(graph, node.id) || holdsLottie(graph, node))
    .map((node) => node.id)
}

/** Whether a layer is a Lottie frame or holds one. */
function holdsLottie(graph: SceneGraph, node: SceneNode): boolean {
  if (node.pluginData.length > 0 && readLottie(node)) return true
  return graph.getChildren(node.id).some((child) => holdsLottie(graph, child))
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

/**
 * Whether any frame on the page still moves on preview's clock at `now`: one that loops, or one
 * that plays and has not reached its end. A frame held at its end, or waiting to be started, is
 * drawn as it stands without drawing it again.
 */
export function previewMoving(
  graph: SceneGraph,
  pageId: string,
  motion: PreviewMotion,
  now: number
): boolean {
  const elapsed = (motion.pausedAt ?? now) - motion.startedAt
  return previewFrames(graph, pageId).some((frameId) => {
    const frame = graph.getNode(frameId)
    if (!frame) return false
    const timeline = motionTimeline(frame)
    if (!timeline.autoplay && !motion.started) return false
    return timeline.loop || elapsed < timeline.duration
  })
}

/** Where each of a page's animated frames is on its own timeline at `now`, in preview. */
export function previewMoments(
  graph: SceneGraph,
  pageId: string,
  motion: PreviewMotion,
  now: number
): { frameId: string; time: number }[] {
  return previewFrames(graph, pageId).map((frameId) => ({
    frameId,
    time: previewTimelineTime(graph, frameId, motion, now)
  }))
}

/** How preview draws a page's animated frames at `now`, each at its own timeline's moment. */
export function previewMotionAt(
  graph: SceneGraph,
  pageId: string,
  motion: PreviewMotion,
  now: number
): MotionView {
  return motionAtMoments(graph, previewMoments(graph, pageId, motion, now))
}
