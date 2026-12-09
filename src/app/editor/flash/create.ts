import type { Editor } from '@open-pencil/core'

type FlashRenderer = Pick<
  NonNullable<Editor['renderer']>,
  | 'hasActiveFlashes'
  | 'flashNode'
  | 'aiMarkActive'
  | 'aiMarkDone'
  | 'aiFlashDone'
  | 'aiClearActive'
  | 'aiClearAll'
>

/** What the flashes draw with: the canvas's renderer, and the overlay frame that shows each step. */
export interface FlashHost {
  readonly renderer: FlashRenderer | null
  requestOverlayFrame(): void
}

/**
 * Flashes and AI pulses on the canvas. While one is showing, every animation frame asks for the
 * overlays to be drawn again, since the canvas draws only when something asks it to; the scene
 * stays as it is.
 */
export function createFlashActions(editor: FlashHost) {
  let flashRafId = 0

  function pumpFlashes() {
    if (!editor.renderer?.hasActiveFlashes) {
      flashRafId = 0
      return
    }
    editor.requestOverlayFrame()
    flashRafId = requestAnimationFrame(pumpFlashes)
  }

  function flashNodes(nodeIds: string[]) {
    const renderer = editor.renderer
    if (!renderer) return
    for (const id of nodeIds) renderer.flashNode(id)
    if (!flashRafId) pumpFlashes()
  }

  function aiMarkActive(nodeIds: string[]) {
    if (!editor.renderer) return
    editor.renderer.aiMarkActive(nodeIds)
    if (!flashRafId) pumpFlashes()
  }

  function aiMarkDone(nodeIds: string[]) {
    if (!editor.renderer) return
    editor.renderer.aiMarkDone(nodeIds)
    if (!flashRafId) pumpFlashes()
  }

  function aiFlashDone(nodeIds: string[]) {
    if (!editor.renderer) return
    editor.renderer.aiFlashDone(nodeIds)
    if (!flashRafId) pumpFlashes()
  }

  /** Stops the pulse on the layers named; the frame is drawn again so none is left behind. */
  function aiClearActive(nodeIds: readonly string[]) {
    if (!editor.renderer) return
    editor.renderer.aiClearActive(nodeIds)
    editor.requestOverlayFrame()
  }

  function aiClearAll() {
    editor.renderer?.aiClearAll()
  }

  return {
    flashNodes,
    aiMarkActive,
    aiMarkDone,
    aiFlashDone,
    aiClearActive,
    aiClearAll
  }
}
