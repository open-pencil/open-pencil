import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { readLottie } from '@open-pencil/scene-graph/lottie'
import { hasMotion, motionTimeline } from '@open-pencil/scene-graph/motion'

import { playIslandRoots } from '#core/editor/play/islands'
import type { EditorState } from '#core/editor/types'
import type { TimelineMoment } from '#core/geometry/motion'
import { timelinePosition } from '#core/present/player'

import type { PreviewMotion } from './types'

/** Seconds on a clock that only moves forwards, as preview's timelines run on. */
export function previewSeconds(): number {
  return performance.now() / 1000
}

/** A frame whose timeline preview plays, and the layers under it that animate. */
export interface PreviewFrame {
  frameId: string
  layerIds: readonly string[]
}

/** What preview plays on a page, kept while the document and the page stay as they are. */
export interface PreviewPage {
  pageId: string
  sceneVersion: number
  frames: readonly PreviewFrame[]
  islands: ReadonlySet<string>
}

// By editor too: editors sharing a graph count their scene versions apart.
const pages = new WeakMap<SceneGraph, WeakMap<EditorState, PreviewPage>>()

/**
 * The frames on the editor's page whose timelines move something, and the page's play islands,
 * found again only when the document or the page changes, as preview's clock moves neither. A
 * frame plays when a layer under it animates, or when it holds a Lottie frame, whose file plays
 * though its layers may have no tracks, as when only a mask the import left out moves.
 */
export function previewPage(graph: SceneGraph, state: EditorState): PreviewPage {
  const { currentPageId: pageId, sceneVersion } = state
  let byEditor = pages.get(graph)
  if (!byEditor) {
    byEditor = new WeakMap()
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
    if (layerIds.length > 0 || holdsLottie(graph, frame))
      frames.push({ frameId: frame.id, layerIds })
  }
  const page = { pageId, sceneVersion, frames, islands: new Set(playIslandRoots(graph, pageId)) }
  byEditor.set(state, page)
  return page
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
 * Whether any of `frames` still moves on preview's clock at `now`: one that loops, or one that
 * plays and has not reached its end. A frame held at its end, or waiting to be started, is drawn
 * as it stands without drawing it again.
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

/** Where each of `frames` is on its own timeline at `now`, in preview. */
export function previewMoments(
  graph: SceneGraph,
  frames: readonly PreviewFrame[],
  motion: PreviewMotion,
  now: number
): TimelineMoment[] {
  return frames.map(({ frameId, layerIds }) => ({
    frameId,
    layerIds,
    time: previewTimelineTime(graph, frameId, motion, now)
  }))
}
