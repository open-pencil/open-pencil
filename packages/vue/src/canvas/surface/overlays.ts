import { stagedSlide, type Editor } from '@open-pencil/core'
import {
  hitTestIssueMarkers,
  hitTestStatusLabels,
  hitTestTitleButtons,
  hitTestTitleRows,
  type SkiaRenderer
} from '@open-pencil/core/canvas'

import { useViewportKind } from '#vue/editor/viewport-kind/use'

export type RulerVisibilityOptions = {
  showRulers?: boolean
}

export function createRulerVisibility(options?: RulerVisibilityOptions) {
  const { isMobile } = useViewportKind()

  return function shouldShowRulers() {
    if (options?.showRulers === false) return false
    return !isMobile.value
  }
}

export function createCanvasHitTests(editor: Editor, getRenderer: () => SkiaRenderer | null) {
  // A slide on the stage hides every label around it, so none takes a click.
  const onStage = () => stagedSlide(editor.graph, editor.state) !== null

  function hitTestSectionTitle(canvasX: number, canvasY: number) {
    if (onStage()) return null
    return (
      getRenderer()?.hitTestSectionTitle(
        editor.graph,
        canvasX,
        canvasY,
        editor.state.rotationPreview
      ) ?? null
    )
  }

  function hitTestComponentLabel(canvasX: number, canvasY: number) {
    if (onStage()) return null
    return (
      getRenderer()?.hitTestComponentLabel(
        editor.graph,
        canvasX,
        canvasY,
        editor.state.rotationPreview
      ) ?? null
    )
  }

  function hitTestFrameTitle(canvasX: number, canvasY: number) {
    if (onStage()) return null
    return (
      getRenderer()?.hitTestFrameTitle(
        editor.graph,
        canvasX,
        canvasY,
        editor.state.rotationPreview
      ) ?? null
    )
  }

  /** Issue marker under a point in canvas-element CSS pixels, from the last drawn frame. */
  function hitTestIssueMarker(screenX: number, screenY: number) {
    const renderer = getRenderer()
    return renderer ? hitTestIssueMarkers(renderer.issueMarkers, screenX, screenY) : null
  }

  /** Status pill or dot under a point in canvas-element CSS pixels, from the last drawn frame. */
  function hitTestStatusLabel(screenX: number, screenY: number) {
    const renderer = getRenderer()
    return renderer ? hitTestStatusLabels(renderer.statusLabels, screenX, screenY) : null
  }

  /** Title button under a point in canvas-element CSS pixels, from the last drawn frame. */
  function hitTestTitleButton(screenX: number, screenY: number) {
    const renderer = getRenderer()
    return renderer ? hitTestTitleButtons(renderer.titleHits.buttons, screenX, screenY) : null
  }

  /** Title row whose buttons show on hover, under a point in canvas-element CSS pixels. */
  function hitTestTitleRow(screenX: number, screenY: number) {
    const renderer = getRenderer()
    return renderer ? hitTestTitleRows(renderer.titleHits.rows, screenX, screenY) : null
  }

  return {
    hitTestTitleButton,
    hitTestTitleRow,
    hitTestSectionTitle,
    hitTestComponentLabel,
    hitTestFrameTitle,
    hitTestIssueMarker,
    hitTestStatusLabel
  }
}
