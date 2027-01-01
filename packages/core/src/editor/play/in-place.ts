import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import type { EditorState } from '#core/editor/types'
import {
  canPlay,
  previewFrames,
  previewPage,
  previewSeconds,
  previewTimelineTime,
  type PreviewFrame
} from '#core/editor/views/preview'
import { resolveEditorProfile } from '#core/editor/views/profile'
import type { LiveRun, PreviewMotion } from '#core/editor/views/types'

import { runsAsIsland } from './islands'

/**
 * How a frame plays in place: its timeline runs or is paused, `still` when nothing in it moves on
 * one, or null when it does not play.
 */
export type FramePlayState = 'playing' | 'paused' | 'still' | null

/** Whether a frame can play, and how it plays now, as its title's Play shows it. */
export interface FramePlay {
  playable: boolean
  state: FramePlayState
}

// By editor too: editors sharing a graph count their scene versions apart.
const playable = new WeakMap<
  LiveInputs,
  WeakMap<SceneNode, { sceneVersion: number; playable: boolean }>
>()

/**
 * Whether a frame can play and how it plays now on a canvas, as its title's Play shows it. Whether
 * it can is read again only when the document changes, as titles ask on every frame drawn.
 */
export function framePlay(graph: SceneGraph, state: LiveInputs, frameId: string): FramePlay {
  const node = graph.getNode(frameId)
  if (!node) return { playable: false, state: null }
  let byNode = playable.get(state)
  if (!byNode) {
    byNode = new WeakMap()
    playable.set(state, byNode)
  }
  let known = byNode.get(node)
  if (known?.sceneVersion !== state.sceneVersion) {
    known = { sceneVersion: state.sceneVersion, playable: canPlay(graph, node) }
    byNode.set(node, known)
  }
  const { frames, inPlace } = liveFrames(graph, state)
  if (!inPlace?.includes(frameId)) return { playable: known.playable, state: null }
  // A section that plays has the timelines of its frames, all on its one run.
  const frame = frames.find((live) => graph.isWithin(live.frameId, frameId))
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
  const playsInPlace = !profile.live && state.playingFrames.size > 0 && profile.editChrome
  // What played last would keep a document since replaced in memory.
  if (!playsInPlace) played.delete(state)
  if (profile.live) {
    const run = profile.live
    const { frames, islands } = previewPage(graph, state)
    return {
      frames: frames.map((frame) => ({ ...frame, motion: run.motion })),
      islands: [...islands].map((id) => ({ id, run })),
      inPlace: null
    }
  }
  if (!playsInPlace) return NOTHING_LIVE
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
    if (edited && graph.isWithin(edited, id)) continue
    // A frame inside another that plays is already part of that one.
    if ([...playing.keys()].some((other) => other !== id && graph.isWithin(id, other))) continue
    inPlace.push(id)
    for (const frame of previewFrames(graph, node)) frames.push({ ...frame, motion: run.motion })
    if (runsAsIsland(graph, node)) islands.push({ id, run })
  }
  return { frames, islands, inPlace }
}

/**
 * The run a frame plays in place on: its own, or that of the section around it, whose frames play
 * timelines of their own. One that does not play now, as inside another frame that does or while
 * its text is edited, has none.
 */
function runInPlace(graph: SceneGraph, state: LiveInputs, frameId: string): LiveRun | undefined {
  const { inPlace } = liveFrames(graph, state)
  const played = graph.closest(frameId, ({ id }) => inPlace?.includes(id) ?? false)
  if (!played || (played.id !== frameId && played.type !== 'SECTION')) return undefined
  return state.playingFrames.get(played.id)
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
  const { motionPlayhead } = state
  const preview = resolveEditorProfile(state).live
  if (preview) return previewTimelineTime(graph, frameId, preview.motion, previewSeconds())
  const run = runInPlace(graph, state, frameId)
  if (!run) return null
  return motionPlayhead && graph.isWithin(frameId, motionPlayhead.frameId)
    ? motionPlayhead.time
    : previewTimelineTime(graph, frameId, run.motion, previewSeconds())
}
