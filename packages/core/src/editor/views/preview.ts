import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { readLottie } from '@open-pencil/scene-graph/lottie'
import { motionLayerIds, motionTimeline, timelineFrame } from '@open-pencil/scene-graph/motion'
import { readShaderPaints } from '@open-pencil/scene-graph/shaders'

import type { TitlePlay } from '#core/canvas/labels/buttons'
import { playIslandRoots, runsAsIsland } from '#core/editor/play/islands'
import type { EditorState } from '#core/editor/types'
import type { TimelineMoment } from '#core/geometry/motion'
import { timelinePosition } from '#core/present/player'

import { resolveEditorProfile } from './profile'
import type { LiveRun, PreviewMotion } from './types'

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
  const frames: PreviewFrame[] = []
  for (const node of graph.getChildren(pageId)) {
    const frame = previewFrame(graph, node)
    if (frame) frames.push(frame)
  }
  const page = { pageId, sceneVersion, frames, islands: new Set(playIslandRoots(graph, pageId)) }
  byEditor.set(state, page)
  return page
}

/** What plays on a timeline in a frame, or null when nothing in it moves. */
function previewFrame(graph: SceneGraph, frame: SceneNode): PreviewFrame | null {
  const layerIds = motionLayerIds(graph, frame.id)
  return layerIds.length > 0 || holds(graph, frame, isLottie)
    ? { frameId: frame.id, layerIds }
    : null
}

const isLottie = (node: SceneNode) => node.pluginData.length > 0 && readLottie(node) !== null
const paintsShader = (node: SceneNode) => readShaderPaints(node).length > 0

/** Whether a layer, or one inside it, is what `matches` looks for. */
function holds(graph: SceneGraph, node: SceneNode, matches: (node: SceneNode) => boolean): boolean {
  return matches(node) || graph.getChildren(node.id).some((child) => holds(graph, child, matches))
}

/** Whether playing a frame would show anything: a control, a timeline, or an animated shader. */
export function canPlay(graph: SceneGraph, frame: SceneNode): boolean {
  return (
    runsAsIsland(graph, frame) ||
    previewFrame(graph, frame) !== null ||
    holds(graph, frame, paintsShader)
  )
}

const playable = new WeakMap<SceneNode, { sceneVersion: number; playable: boolean }>()

/**
 * Whether a frame can play and how it plays now on a canvas, as its title's Play shows it. Whether
 * it can is read again only when the document changes, as titles ask on every frame drawn.
 */
export function framePlay(graph: SceneGraph, state: LiveInputs, frameId: string): TitlePlay {
  const node = graph.getNode(frameId)
  if (!node) return { playable: false, state: null }
  let known = playable.get(node)
  if (known?.sceneVersion !== state.sceneVersion) {
    known = { sceneVersion: state.sceneVersion, playable: canPlay(graph, node) }
    playable.set(node, known)
  }
  const { frames, inPlace } = liveFrames(graph, state)
  if (!inPlace?.includes(frameId)) return { playable: known.playable, state: null }
  const frame = frames.find((live) => live.frameId === frameId)
  const motion = frame?.motion
  if (!motion) return { playable: known.playable, state: 'still' }
  return { playable: known.playable, state: motion.pausedAt === null ? 'playing' : 'paused' }
}

/** A frame whose timeline plays now, and the clock it plays on. */
export interface LiveFrame extends PreviewFrame {
  motion: PreviewMotion
}

/** A layer that runs as a live island now, and its run. */
export interface LiveIsland {
  id: string
  run: LiveRun
}

/** What plays on a canvas now: everything on the page in preview, or the frames played in place. */
export interface LiveFrames {
  frames: readonly LiveFrame[]
  islands: readonly LiveIsland[]
  /** The frames playing in place of the edited canvas, or null when the whole page plays. */
  inPlace: readonly string[] | null
}

const NOTHING_LIVE: LiveFrames = { frames: [], islands: [], inPlace: [] }

/** The state of a canvas that decides what plays on it. */
export type LiveInputs = Pick<
  EditorState,
  | 'canvasView'
  | 'currentPageId'
  | 'documentKind'
  | 'editingTextId'
  | 'hostRestrictions'
  | 'motionPlayhead'
  | 'nodeEditState'
  | 'playingFrames'
  | 'sceneVersion'
>

/**
 * What plays on a canvas: in preview every frame and control on its page, all on one run, and
 * otherwise the frames played in place, each on its own. One that left the page, or whose text or
 * path is being edited, draws as designed meanwhile.
 */
export function liveFrames(graph: SceneGraph, state: LiveInputs): LiveFrames {
  const profile = resolveEditorProfile(state)
  if (profile.live) {
    const run = profile.live
    const { frames, islands } = previewPage(graph, state)
    return {
      frames: frames.map((frame) => ({ ...frame, motion: run.motion })),
      islands: [...islands].map((id) => ({ id, run })),
      inPlace: null
    }
  }
  if (state.playingFrames.size === 0 || !profile.editChrome) return NOTHING_LIVE
  const key = {
    graph,
    pageId: state.currentPageId,
    sceneVersion: state.sceneVersion,
    playing: state.playingFrames,
    edited: state.editingTextId ?? state.nodeEditState?.nodeId
  }
  const known = played.get(state)
  if (known && sameKey(known.key, key)) return known.live
  const live = framesInPlace(key)
  played.set(state, { key, live })
  return live
}

/** What decides which frames play in place: read again only when one of these changes. */
interface InPlaceKey {
  graph: SceneGraph
  pageId: string
  sceneVersion: number
  playing: ReadonlyMap<string, LiveRun>
  /** The layer whose text or path is being edited. */
  edited: string | undefined
}

// By editor state, as `pages` is: editors sharing a graph count their scene versions apart.
const played = new WeakMap<LiveInputs, { key: InPlaceKey; live: LiveFrames }>()

/** Whether a layer is `ancestorId` or inside it. */
export function isWithin(graph: SceneGraph, id: string, ancestorId: string): boolean {
  return id === ancestorId || graph.isDescendant(id, ancestorId)
}

const sameKey = (a: InPlaceKey, b: InPlaceKey) =>
  a.graph === b.graph &&
  a.pageId === b.pageId &&
  a.sceneVersion === b.sceneVersion &&
  a.playing === b.playing &&
  a.edited === b.edited

function framesInPlace({ graph, pageId, playing, edited }: InPlaceKey): LiveFrames {
  const frames: LiveFrame[] = []
  const islands: LiveIsland[] = []
  const inPlace: string[] = []
  for (const [id, run] of playing) {
    const node = graph.getNode(id)
    if (!node || graph.pageOf(id) !== pageId) continue
    if (edited && isWithin(graph, edited, id)) continue
    // A frame inside another that plays is already part of that one.
    if ([...playing.keys()].some((other) => other !== id && isWithin(graph, id, other))) continue
    inPlace.push(id)
    const frame = previewFrame(graph, node)
    if (frame) frames.push({ ...frame, motion: run.motion })
    if (runsAsIsland(graph, node)) islands.push({ id, run })
  }
  return { frames, islands, inPlace }
}

/** The timeline a frame plays on: its own, or that of the section around it. */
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

/**
 * Where a frame's timeline is on one canvas, in seconds, or null when nothing plays it there. Each
 * canvas has runs of its own, so pass the pane's own state. The Motion timeline's playhead holds
 * the frames on it at its moment, those playing in place too.
 */
export function liveTimelineTime(
  graph: SceneGraph,
  state: LiveInputs,
  frameId: string
): number | null {
  const { canvasView, motionPlayhead, playingFrames } = state
  if (canvasView.id === 'play')
    return previewTimelineTime(graph, frameId, canvasView.motion, previewSeconds())
  const run = playingFrames.get(frameId)
  // One that does not play now, as inside another that does or while its text is edited, has none.
  if (!run || !liveFrames(graph, state).inPlace?.includes(frameId)) return null
  return motionPlayhead && isWithin(graph, frameId, motionPlayhead.frameId)
    ? motionPlayhead.time
    : previewTimelineTime(graph, frameId, run.motion, previewSeconds())
}
