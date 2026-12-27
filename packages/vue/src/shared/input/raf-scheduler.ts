import { onScopeDispose } from 'vue'

import type { Editor } from '@open-pencil/core'

type FrameCallback = () => void

const schedulers = new WeakMap<Editor, ReturnType<typeof createFrameScheduler>>()

function createFrameScheduler() {
  const inputs = new Map<FrameCallback, FrameCallback>()
  const renders = new Set<FrameCallback>()
  let frameId: number | null = null

  function flush() {
    // Apply input before taking the render snapshot. Repaints it requests belong to
    // this frame, while a renderer requesting more work must wait for the next one.
    const pendingInputs = [...inputs]
    inputs.clear()
    try {
      for (const [input] of pendingInputs) input()
    } finally {
      frameId = null
      const pending = [...renders]
      renders.clear()
      if (inputs.size) requestFrame()
      try {
        for (const render of pending) render()
      } finally {
        // The tile renderer needs the active pan or zoom phase while drawing.
        for (const [, settle] of pendingInputs) settle()
      }
    }
  }

  function requestFrame() {
    if (frameId === null) frameId = requestAnimationFrame(flush)
  }

  return {
    schedule(callback: FrameCallback) {
      renders.add(callback)
      requestFrame()
    },
    scheduleInput(callback: FrameCallback, settle: FrameCallback) {
      inputs.set(callback, settle)
      requestFrame()
    },
    cancel(callback: FrameCallback) {
      inputs.delete(callback)
      renders.delete(callback)
      if (!inputs.size && !renders.size && frameId !== null) {
        cancelAnimationFrame(frameId)
        frameId = null
      }
    }
  }
}

export function getFrameScheduler(editor: Editor) {
  const existing = schedulers.get(editor)
  if (existing) return existing
  const scheduler = createFrameScheduler()
  schedulers.set(editor, scheduler)
  return scheduler
}

export function useNavigationFrame(editor: Editor, apply: FrameCallback, settle: FrameCallback) {
  const scheduler = getFrameScheduler(editor)
  onScopeDispose(() => scheduler.cancel(apply))
  return () => scheduler.scheduleInput(apply, settle)
}
