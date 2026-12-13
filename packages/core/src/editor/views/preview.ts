import type { SceneGraph } from '@open-pencil/scene-graph'
import { hasMotion, motionTimeline } from '@open-pencil/scene-graph/motion'

import { playIslandRoots } from '#core/editor/play/islands'
import type { EditorState } from '#core/editor/types'
import { motionAtMoments, type MotionView } from '#core/geometry/motion'
import { timelinePosition } from '#core/present/player'

import type { PreviewMotion } from './types'

/** Seconds on a clock that only moves forwards, as preview's timelines run on. */
export function previewSeconds(): number {
  return performance.now() / 1000
}

interface PreviewFrame {
  frameId: string
  layerIds: readonly string[]
}

interface PreviewPage {
  pageId: string
  sceneVersion: number
  frames: readonly PreviewFrame[]
  islands: ReadonlySet<string>
}

// Editors sharing a graph advance their scene versions independently.
const pages = new WeakMap<SceneGraph, WeakMap<EditorState, PreviewPage>>()

/** Repaints advance the clock without changing which layers animate or host controls. */
export function previewPage(graph: SceneGraph, state: EditorState): PreviewPage {
  const { currentPageId: pageId, sceneVersion } = state
  let byEditor = pages.get(graph)
  if (!byEditor) {
    byEditor = new WeakMap<EditorState, PreviewPage>()
    pages.set(graph, byEditor)
  }
  const known = byEditor.get(state)
  if (known?.pageId === pageId && known.sceneVersion === sceneVersion) return known
  const frames: PreviewFrame[] = []
  for (const frame of graph.getChildren(pageId)) {
    const layerIds = graph
      .flattenTree(frame.id)
      .filter(({ node }) => hasMotion(node))
      .map(({ node }) => node.id)
    if (hasMotion(frame)) layerIds.unshift(frame.id)
    if (layerIds.length > 0) frames.push({ frameId: frame.id, layerIds })
  }
  const page = { pageId, sceneVersion, frames, islands: new Set(playIslandRoots(graph, pageId)) }
  byEditor.set(state, page)
  return page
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
  frames: readonly PreviewFrame[],
  motion: PreviewMotion,
  now: number
): boolean {
  const elapsed = (motion.pausedAt ?? now) - motion.startedAt
  return frames.some(({ frameId }) => {
    const frame = graph.getNode(frameId)
    if (!frame) return false
    const timeline = motionTimeline(frame)
    if (!timeline.autoplay && !motion.started) return false
    return timeline.loop || elapsed < timeline.duration
  })
}

/** How preview draws a page's animated frames at `now`, each at its own timeline's moment. */
export function previewMotionAt(
  graph: SceneGraph,
  frames: readonly PreviewFrame[],
  motion: PreviewMotion,
  now: number
): MotionView {
  return motionAtMoments(
    graph,
    frames.map(({ frameId, layerIds }) => ({
      frameId,
      layerIds,
      time: previewTimelineTime(graph, frameId, motion, now)
    }))
  )
}
