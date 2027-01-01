import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { readLottie } from '@open-pencil/scene-graph/lottie'
import {
  hasMotion,
  motionLayerIds,
  motionTimeline,
  timelineFrame
} from '@open-pencil/scene-graph/motion'
import { readShaderPaints } from '@open-pencil/scene-graph/shaders'

import type { LiveFrame } from '#core/editor/play/in-place'
import { playIslandRoots, runsAsIsland } from '#core/editor/play/islands'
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

type PreviewPageInputs = Pick<EditorState, 'currentPageId' | 'sceneVersion'>

// By editor too: editors sharing a graph count their scene versions apart.
const pages = new WeakMap<SceneGraph, WeakMap<PreviewPageInputs, PreviewPage>>()

/**
 * The frames on the editor's page whose timelines move something, and the page's play islands,
 * found again only when the document or the page changes, as preview's clock moves neither. A
 * frame plays when a layer under it animates, or when it holds a Lottie frame, whose file plays
 * though its layers may have no tracks, as when only a mask the import left out moves.
 */
export function previewPage(graph: SceneGraph, state: PreviewPageInputs): PreviewPage {
  const { currentPageId: pageId, sceneVersion } = state
  let byEditor = pages.get(graph)
  if (!byEditor) {
    byEditor = new WeakMap()
    pages.set(graph, byEditor)
  }
  const known = byEditor.get(state)
  if (known?.pageId === pageId && known.sceneVersion === sceneVersion) return known
  const frames = graph.getChildren(pageId).flatMap((node) => previewFrames(graph, node))
  const page = { pageId, sceneVersion, frames, islands: new Set(playIslandRoots(graph, pageId)) }
  byEditor.set(state, page)
  return page
}

/**
 * The timelines that play in a layer: its own, when something in it moves. A section only groups
 * frames, so each frame in one plays its own, and the section one that moves nothing but itself.
 */
export function previewFrames(graph: SceneGraph, node: SceneNode): PreviewFrame[] {
  if (node.type === 'SECTION') {
    const own = hasMotion(node) ? [{ frameId: node.id, layerIds: [node.id] }] : []
    return [...own, ...graph.getChildren(node.id).flatMap((child) => previewFrames(graph, child))]
  }
  const layerIds = motionLayerIds(graph, node.id)
  return layerIds.length > 0 || holds(graph, node, isLottie) ? [{ frameId: node.id, layerIds }] : []
}

const isLottie = (node: SceneNode) => node.pluginData.length > 0 && readLottie(node) !== null
const paintsShader = (node: SceneNode) => readShaderPaints(node).length > 0

/** Whether a layer, or one inside it, is what `matches` looks for. */
function holds(graph: SceneGraph, node: SceneNode, matches: (node: SceneNode) => boolean): boolean {
  return matches(node) || graph.flattenTree(node.id).some((inside) => matches(inside.node))
}

/** Whether playing a frame would show anything: a control, a timeline, or an animated shader. */
export function canPlay(graph: SceneGraph, frame: SceneNode): boolean {
  return (
    runsAsIsland(graph, frame) ||
    previewFrames(graph, frame).length > 0 ||
    holds(graph, frame, paintsShader)
  )
}

/** The timeline a frame plays on: its own, or that of the top-level frame around it. */
function frameTimeline(graph: SceneGraph, frameId: string) {
  const frame = graph.getNode(frameId)
  return frame ? motionTimeline(timelineFrame(graph, frame) ?? frame) : null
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
  const timeline = frameTimeline(graph, frameId)
  if (!timeline) return 0
  if (!timeline.autoplay && !motion.started) return 0
  const elapsed = (motion.pausedAt ?? now) - motion.startedAt
  return timelinePosition({ ...timeline, autoplay: true }, elapsed)
}

/**
 * Whether any of `frames` still moves at `now`: one that loops, or one that plays and has not
 * reached its end. A frame held at its end, paused, or waiting to be started, is drawn as it
 * stands without drawing it again.
 */
export function previewMoving(
  graph: SceneGraph,
  frames: readonly LiveFrame[],
  now: number
): boolean {
  return frames.some(({ frameId, motion }) => {
    if (motion.pausedAt !== null) return false
    const timeline = frameTimeline(graph, frameId)
    if (!timeline || (!timeline.autoplay && !motion.started)) return false
    return timeline.loop || now - motion.startedAt < timeline.duration
  })
}

/** Where each of `frames` is on its own timeline at `now`. */
export function previewMoments(
  graph: SceneGraph,
  frames: readonly LiveFrame[],
  now: number
): TimelineMoment[] {
  return frames.map(({ frameId, layerIds, motion }) => ({
    frameId,
    layerIds,
    time: previewTimelineTime(graph, frameId, motion, now)
  }))
}
