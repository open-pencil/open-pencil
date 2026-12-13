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

/**
 * What the flashes draw with: the focused canvas's renderer, which new flashes go to, every
 * canvas's renderer, which may still show earlier ones, and the repaint that shows each step.
 */
export interface FlashHost {
  readonly renderer: FlashRenderer | null
  readonly canvasRenderers: readonly FlashRenderer[]
  requestRepaint(options?: { overlaysOnly?: boolean }): void
}

/**
 * Flashes and AI pulses on the canvas. While one is showing, every animation frame asks for the
 * overlays to be drawn again, since the canvas draws only when something asks it to; the scene
 * stays as it is.
 */
export function createFlashActions(editor: FlashHost) {
  let flashRafId = 0

  function pumpFlashes() {
    // A canvas focused since a pulse began may not be the one showing it.
    if (!editor.canvasRenderers.some((renderer) => renderer.hasActiveFlashes)) {
      flashRafId = 0
      // A flash that ended since the last frame is still on the canvas until it is drawn again.
      editor.requestRepaint({ overlaysOnly: true })
      return
    }
    editor.requestRepaint({ overlaysOnly: true })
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

  /**
   * Stops the pulse on the layers named on every canvas, as the one that showed it may no longer
   * be focused; the frame is drawn again so none is left behind.
   */
  function aiClearActive(nodeIds: readonly string[]) {
    for (const renderer of editor.canvasRenderers) renderer.aiClearActive(nodeIds)
    editor.requestRepaint({ overlaysOnly: true })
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
