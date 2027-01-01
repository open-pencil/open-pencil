import type { SceneNode } from '@open-pencil/scene-graph'

import { nextFrame } from '#core/editor/next-frame'
import { flowStartId } from '#core/editor/play/flow'
import {
  framePlay as framePlayOn,
  liveFrames,
  liveTimelineTime,
  type FramePlay
} from '#core/editor/play/in-place'
import type { EditorContext } from '#core/editor/types'

import { createMotionActions } from './motion'
import { canPlay, previewMoving, previewPage, previewSeconds } from './preview'
import { EDIT_VIEW, resolveEditorProfile } from './profile'
import type { CanvasView, LiveRun, PreviewMotion } from './types'

/** Records a change to a layer as one undo step, as the editor's own edits do. */
type UpdateNodeWithUndo = (id: string, changes: Partial<SceneNode>, label?: string) => void

export function createCanvasViewActions(
  ctx: EditorContext,
  updateNodeWithUndo: UpdateNodeWithUndo
) {
  function setCanvasView(view: CanvasView): void {
    ctx.state.canvasView = view
    ctx.requestRepaint()
  }

  /** Leaves the canvas's view for the one it returns to; false when there is none to leave. */
  function leaveCanvasView(): boolean {
    const target = resolveEditorProfile(ctx.state).leaveTo
    if (!target) return false
    setCanvasView(target)
    return true
  }

  let cancelFrame: (() => void) | null = null

  /**
   * Repaints the canvas each frame while a timeline plays on it, in preview or in a frame played in
   * place, so the canvas draws every frame's motion at its moment; stops once nothing is left
   * moving, after drawing the moment the last timeline ended on.
   */
  function playFrames(): void {
    cancelFrame?.()
    cancelFrame = null
    const { frames } = liveFrames(ctx.graph, ctx.state)
    if (!frames.some(({ motion }) => motion.pausedAt === null)) return
    ctx.requestRepaint('scene')
    if (!previewMoving(ctx.graph, frames, previewSeconds())) return
    cancelFrame = nextFrame(() => {
      cancelFrame = null
      playFrames()
    })
  }

  /** A clock for preview's timelines, started now; a restart plays those that wait too. */
  const startedMotion = (started: boolean): PreviewMotion => ({
    startedAt: previewSeconds(),
    pausedAt: null,
    started
  })

  /** The clock paused at `now`, or running on from where it was paused. */
  const toggledMotion = (motion: PreviewMotion, now: number): PreviewMotion =>
    motion.pausedAt === null
      ? { ...motion, pausedAt: now }
      : { ...motion, startedAt: motion.startedAt + now - motion.pausedAt, pausedAt: null }

  function setPlayingFrames(frames: ReadonlyMap<string, LiveRun>): void {
    ctx.state.playingFrames = frames
    ctx.requestRepaint()
    playFrames()
  }

  /** Stops every frame played in place; true when one was playing. */
  function stopAllFrames(): boolean {
    if (ctx.state.playingFrames.size === 0) return false
    setPlayingFrames(new Map())
    return true
  }

  /** Whether playing a frame in place would show anything: a control, motion, or a shader. */
  function canPlayFrame(frameId: string): boolean {
    const frame = ctx.graph.getNode(frameId)
    return !!frame && canPlay(ctx.graph, frame)
  }

  /**
   * Plays one frame in place: its controls run as live components and its timelines play, while
   * everything around it is edited as before. Several can play at once. Its motion starts even
   * when it waits to be started, as the frame was started by hand.
   */
  function playFrame(frameId: string): void {
    if (ctx.state.canvasView.id !== 'edit' || ctx.state.playingFrames.has(frameId)) return
    if (!canPlayFrame(frameId)) return
    releaseFromTimeline(frameId)
    const run = { revision: 0, motion: startedMotion(true) }
    setPlayingFrames(new Map(ctx.state.playingFrames).set(frameId, run))
  }

  /** Takes a frame back from the Motion timeline, whose playhead would hold it at its moment. */
  function releaseFromTimeline(frameId: string): void {
    const playhead = ctx.state.motionPlayhead
    if (playhead && ctx.graph.isWithin(frameId, playhead.frameId)) motion.clearMotionPlayhead()
  }

  /** Stops a frame played in place; the canvas draws it as designed again. */
  function stopFrame(frameId: string): void {
    if (!ctx.state.playingFrames.has(frameId)) return
    const frames = new Map(ctx.state.playingFrames)
    frames.delete(frameId)
    setPlayingFrames(frames)
  }

  /** Starts a frame played in place over: its controls as designed, its timeline from its start. */
  function resetFrame(frameId: string): void {
    const run = ctx.state.playingFrames.get(frameId)
    if (!run) return
    releaseFromTimeline(frameId)
    const restarted = { revision: run.revision + 1, motion: startedMotion(true) }
    setPlayingFrames(new Map(ctx.state.playingFrames).set(frameId, restarted))
  }

  /** Pauses the timeline of a frame played in place, or plays it on from there. */
  function toggleFrameMotion(frameId: string): void {
    const run = ctx.state.playingFrames.get(frameId)
    if (!run) return
    const motion = toggledMotion(run.motion, previewSeconds())
    setPlayingFrames(new Map(ctx.state.playingFrames).set(frameId, { ...run, motion }))
  }

  /** Whether a frame can play in place, and how it plays now. */
  function framePlay(frameId: string): FramePlay {
    return framePlayOn(ctx.graph, ctx.state, frameId)
  }

  /**
   * Preview this canvas: layers holding controls run as live components, and every frame's
   * timeline plays as it would on a page.
   */
  function startPlay(): void {
    if (ctx.state.canvasView.id === 'play') return
    ctx.state.hoveredNodeId = null
    // The whole page plays now, the frames played in place with it.
    ctx.state.playingFrames = new Map()
    setCanvasView({ id: 'play', revision: 0, motion: startedMotion(false) })
    playFrames()
  }

  /** Go back to editing; the canvas draws every layer again, those played in place too. */
  function stopPlay(): void {
    stopAllFrames()
    if (ctx.state.canvasView.id === 'play') setCanvasView(EDIT_VIEW)
    cancelFrame?.()
    cancelFrame = null
  }

  function togglePlay(): void {
    if (ctx.state.canvasView.id === 'play') stopPlay()
    else startPlay()
  }

  /**
   * Put every control back as designed by running the islands afresh, and play every timeline
   * from its start, those that wait to be started too.
   */
  function resetPlay(): void {
    const view = ctx.state.canvasView
    if (view.id !== 'play') return
    ctx.state.canvasView = { id: 'play', revision: view.revision + 1, motion: startedMotion(true) }
    playFrames()
  }

  /** Pauses preview's timelines where they are, or plays them on from there. */
  function togglePlayMotion(): void {
    const view = ctx.state.canvasView
    if (view.id !== 'play') return
    const now = previewSeconds()
    const { motion } = view
    ctx.state.canvasView = {
      ...view,
      motion: toggledMotion(motion, now)
    }
    ctx.requestRepaint()
    playFrames()
  }

  /**
   * Whether preview plays motion on the page, or holds it paused; null when the canvas is not
   * previewing or no frame on the page animates.
   */
  function playMotionState(): 'playing' | 'paused' | null {
    const view = ctx.state.canvasView
    if (view.id !== 'play' || previewPage(ctx.graph, ctx.state).frames.length === 0) return null
    return view.motion.pausedAt === null ? 'playing' : 'paused'
  }

  /**
   * Where a frame's timeline is as it plays, in preview or in place, or null when it does neither.
   */
  function playTimelineTime(frameId: string): number | null {
    return liveTimelineTime(ctx.graph, ctx.state, frameId)
  }

  /**
   * Plays the page's prototype on its own, full screen: from the selected frame, or where the
   * page's first flow starts. False when the page has no frame to play.
   */
  function startFullScreenPreview(): boolean {
    const startId = flowStartId(ctx.graph, ctx.state.currentPageId, ctx.state.selectedIds)
    if (startId === null) return false
    const run = { revision: 0, motion: startedMotion(false) }
    ctx.state.fullScreenPreview = { startId, run }
    return true
  }

  function stopFullScreenPreview(): void {
    ctx.state.fullScreenPreview = null
  }

  // Another document's layers start from their designed state, not from the old islands'.
  ctx.onEditorEvent('graph:replaced', () => {
    stopAllFrames()
    stopFullScreenPreview()
    resetPlay()
  })
  // Another page may have motion to play where the last had none; frames played in place stop.
  ctx.onEditorEvent('page:changed', () => {
    if (!stopAllFrames()) playFrames()
  })
  // A timeline changed while preview stood still, such as one lengthened past where it ended,
  // may move again; a change to the document is what can do that.
  let sceneVersion = -1
  ctx.onEditorEvent('render:requested', (versions) => {
    if (versions.sceneVersion === sceneVersion) return
    sceneVersion = versions.sceneVersion
    if (!cancelFrame) playFrames()
  })

  const motion = createMotionActions(ctx, updateNodeWithUndo)

  return {
    leaveCanvasView,
    startPlay,
    stopPlay,
    togglePlay,
    startFullScreenPreview,
    stopFullScreenPreview,
    resetPlay,
    togglePlayMotion,
    playMotionState,
    playTimelineTime,
    playFrame,
    stopFrame,
    resetFrame,
    toggleFrameMotion,
    framePlay,
    // The Motion timeline's playhead, whose moment the edit view draws.
    ...motion
  }
}
