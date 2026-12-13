import type { SceneNode } from '@open-pencil/scene-graph'

import { nextFrame } from '#core/editor/next-frame'
import type { EditorContext } from '#core/editor/types'

import { createMotionActions } from './motion'
import { previewMoving, previewPage, previewSeconds, previewTimelineTime } from './preview'
import { EDIT_VIEW, resolveEditorProfile } from './profile'
import type { CanvasView, PreviewMotion } from './types'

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
   * Repaints the canvas each frame while preview plays a timeline on the page, so the canvas draws
   * every frame's motion at its moment; stops once preview is paused, left, or has nothing left
   * moving, after drawing the moment the last timeline ended on.
   */
  function playFrames(): void {
    cancelFrame?.()
    cancelFrame = null
    const view = ctx.state.canvasView
    if (view.id !== 'play' || view.motion.pausedAt !== null) return
    const { frames } = previewPage(ctx.graph, ctx.state.currentPageId, ctx.state.sceneVersion)
    if (frames.length === 0) return
    ctx.requestRepaint({ previewTick: true })
    if (!previewMoving(ctx.graph, frames, view.motion, previewSeconds())) return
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

  /**
   * Preview this canvas: layers holding controls run as live components, and every frame's
   * timeline plays as it would on a page.
   */
  function startPlay(): void {
    if (ctx.state.canvasView.id === 'play') return
    ctx.state.hoveredNodeId = null
    setCanvasView({ id: 'play', revision: 0, motion: startedMotion(false) })
    playFrames()
  }

  /** Go back to editing; the canvas draws every layer again. */
  function stopPlay(): void {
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
      motion:
        motion.pausedAt === null
          ? { ...motion, pausedAt: now }
          : { ...motion, startedAt: motion.startedAt + now - motion.pausedAt, pausedAt: null }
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
    if (
      view.id !== 'play' ||
      previewPage(ctx.graph, ctx.state.currentPageId, ctx.state.sceneVersion).frames.length === 0
    )
      return null
    return view.motion.pausedAt === null ? 'playing' : 'paused'
  }

  /** Where preview is on a frame's timeline, or null when the canvas is not previewing. */
  function playTimelineTime(frameId: string): number | null {
    const view = ctx.state.canvasView
    if (view.id !== 'play') return null
    return previewTimelineTime(ctx.graph, frameId, view.motion, previewSeconds())
  }

  // Another document's layers start from their designed state, not from the old islands'.
  ctx.onEditorEvent('graph:replaced', resetPlay)
  // Another page may have motion to play where the last had none.
  ctx.onEditorEvent('page:changed', playFrames)
  // A timeline changed while preview stood still, such as one lengthened past where it ended,
  // may move again; a change to the document is what can do that.
  let sceneVersion = -1
  ctx.onEditorEvent('render:requested', (versions) => {
    if (versions.sceneVersion === sceneVersion) return
    sceneVersion = versions.sceneVersion
    if (!cancelFrame) playFrames()
  })

  return {
    leaveCanvasView,
    startPlay,
    stopPlay,
    togglePlay,
    resetPlay,
    togglePlayMotion,
    playMotionState,
    playTimelineTime,
    // The Motion timeline's playhead, whose moment the edit view draws.
    ...createMotionActions(ctx, updateNodeWithUndo)
  }
}
