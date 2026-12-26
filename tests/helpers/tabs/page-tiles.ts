import { SkiaRenderer } from '@open-pencil/core/canvas'
import type { getCanvasKit } from '@open-pencil/core/canvaskit'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

/** A view that holds the fixtures' whole row of 100 px squares at 100%. */
const VIEW = { width: 800, height: 400 }
/**
 * Far more frames than the few tiles of that view take, so a page that never settles fails the
 * test that needs it rather than hanging.
 */
const MAX_FRAMES = 60

/** A renderer at rest over the page, with its fonts loaded and no tiles drawn yet. */
export function pageRenderer(
  ck: Awaited<ReturnType<typeof getCanvasKit>>,
  pageId: string
): SkiaRenderer {
  const surface = expectDefined(ck.MakeSurface(VIEW.width, VIEW.height), 'surface')
  const renderer = new SkiaRenderer(ck, surface)
  renderer.pageId = pageId
  renderer.viewportWidth = VIEW.width
  renderer.viewportHeight = VIEW.height
  renderer.dpr = 1
  renderer.zoom = 1
  renderer.navigationPhase = 'idle'
  renderer.fontsLoaded = true
  return renderer
}

export function drawTileFrame(renderer: SkiaRenderer, graph: SceneGraph) {
  const canvas = renderer.surface.getCanvas()
  const result = renderer.tiledScene.renderFrame(renderer, canvas, graph, 1, 0)
  renderer.tiledSceneCovered = result.covered
  return result
}

/** Draws frames until the renderer's tiles hold the page. */
export function drawTiles(renderer: SkiaRenderer, graph: SceneGraph): void {
  for (let frame = 0; frame < MAX_FRAMES; frame++) {
    const result = drawTileFrame(renderer, graph)
    if (result.covered && !result.pending) {
      break
    }
  }
}
