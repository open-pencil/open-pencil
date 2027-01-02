import type { Editor, EditorState } from '@open-pencil/core'

import { getFrameScheduler } from '#vue/shared/input/raf-scheduler'

import type { CanvasRenderLayer } from './types'

type RenderLoopOptions = {
  layer?: CanvasRenderLayer
  getRenderState?: () => EditorState
  isProfilerVisible?: () => boolean
  shouldSuspendRender?: () => boolean
}

function shouldScheduleForSelection(layer: CanvasRenderLayer | undefined) {
  return layer !== 'scene'
}

export function createCanvasRenderLoop(
  editor: Editor,
  renderNow: () => void,
  options: RenderLoopOptions = {}
) {
  const getRenderState = options.getRenderState ?? (() => editor.state)
  const scheduler = getFrameScheduler(editor)
  let dirty = true
  let frameScheduled = false
  let lastRenderVersion = -1
  let lastCanvasVersion = -1
  let lastSelectedIds: Set<string> | null = null

  function renderFrame() {
    frameScheduled = false
    const state = getRenderState()
    if (options.shouldSuspendRender?.() === true) {
      dirty = true
      scheduleFrame()
      return
    }

    const versionChanged = state.renderVersion !== lastRenderVersion
    const sceneChanged = state.canvasVersion !== lastCanvasVersion
    const selectionChanged = state.selectedIds !== lastSelectedIds
    if (dirty || versionChanged || sceneChanged || selectionChanged) {
      dirty = false
      renderNow()
    }
  }

  const scheduleFrame = () => {
    if (frameScheduled) return
    frameScheduled = true
    scheduler.schedule(renderFrame)
  }

  const scheduleDirtyFrame = () => {
    dirty = true
    scheduleFrame()
  }

  /** Whether a repaint of the scene alone changes this canvas: overlays show only its profiler. */
  const drawsWithScene = () =>
    options.layer !== 'overlays' || options.isProfilerVisible?.() === true

  const unsubscribe = [
    editor.onEditorEvent('render:requested', scheduleDirtyFrame),
    editor.onEditorEvent('viewport:changed', scheduleFrame),
    editor.onEditorEvent('repaint:requested', ({ layer }) => {
      if (layer === 'full' || drawsWithScene()) scheduleDirtyFrame()
    })
  ]

  if (shouldScheduleForSelection(options.layer)) {
    unsubscribe.push(editor.onEditorEvent('selection:changed', scheduleFrame))
    // An overlay animation's frame leaves the scene as it is.
    unsubscribe.push(editor.onEditorEvent('overlays:animated', scheduleDirtyFrame))
  }

  function markRendered() {
    const state = getRenderState()
    lastRenderVersion = state.renderVersion
    lastCanvasVersion = state.canvasVersion
    lastSelectedIds = state.selectedIds
  }

  function pause() {
    for (const off of unsubscribe) off()
    if (frameScheduled) {
      scheduler.cancel(renderFrame)
      frameScheduled = false
    }
  }

  return {
    pause,
    markRendered,
    markDirty() {
      dirty = true
      scheduleFrame()
    }
  }
}
