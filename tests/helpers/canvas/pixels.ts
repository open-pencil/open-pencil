import type { Page } from '@playwright/test'

import type { Vector } from '@open-pencil/scene-graph/primitives'

/** Read freshly painted pixels of one canvas in sRGB, before WebGL discards its drawing buffer. */
async function readPixels(
  page: Page,
  pass: 'scene' | 'overlays',
  points: readonly Vector[]
): Promise<number[][]> {
  return page.evaluate(
    ({ pass, points }) => {
      const store = window.openPencil?.getStore?.()
      const renderer = store?.canvasRenderers.find(
        (candidate) => candidate.tracksSceneSettlement === (pass === 'scene')
      )
      const source = document.querySelector<HTMLCanvasElement>(
        `[data-test-id="${pass === 'scene' ? 'scene-canvas-element' : 'canvas-element'}"]`
      )
      if (!store || !renderer || !source) throw new Error(`Canvas for the ${pass} unavailable`)
      const copy = document.createElement('canvas')
      copy.width = source.width
      copy.height = source.height
      const context = copy.getContext('2d', { colorSpace: 'srgb' })
      if (!context) throw new Error('sRGB canvas unavailable')
      renderer.renderFromEditorState(
        store.state,
        store.graph,
        store.textEditor,
        renderer.viewportWidth,
        renderer.viewportHeight,
        false,
        pass,
        true
      )
      context.drawImage(source, 0, 0)
      const pixels = points.map((point) =>
        Array.from(
          context.getImageData(
            Math.floor(point.x * devicePixelRatio),
            Math.floor(point.y * devicePixelRatio),
            1,
            1
          ).data
        )
      )
      store.requestRepaint()
      return pixels
    },
    { pass, points }
  )
}

export function readScenePixels(page: Page, points: readonly Vector[]): Promise<number[][]> {
  return readPixels(page, 'scene', points)
}

/** The selection's and edit handles' pixels, on the transparent canvas over the scene. */
export function readOverlayPixels(page: Page, points: readonly Vector[]): Promise<number[][]> {
  return readPixels(page, 'overlays', points)
}
