import type { Page } from '@playwright/test'

import { expect } from '#tests/e2e/fixtures'
import { pageScene, showView, waitForSettledScene } from '#tests/helpers/canvas/page-scene'
import { readScenePixels } from '#tests/helpers/canvas/pixels'
import {
  SAVED_GLYPH_LAYER_BOX,
  SAVED_GLYPH_LAYER_FONT_SIZE
} from '#tests/helpers/canvas/saved-glyph-layer/scene'
import type * as SavedGlyphLayerScenes from '#tests/helpers/canvas/saved-glyph-layer/scene'
import { fontNotice } from '#tests/helpers/fonts/notice'

function samePixel(a: readonly number[], b: readonly number[]): boolean {
  return a.every((channel, index) => channel === b[index])
}

export function savedGlyphLayerDriver(page: () => Page) {
  const scenes = pageScene<typeof SavedGlyphLayerScenes>(
    page,
    '/tests/helpers/canvas/saved-glyph-layer/scene.ts'
  )

  return {
    async show() {
      await showView(page(), { zoom: 1, panX: 0, panY: 0 })
      const texts = await scenes.build('createSavedGlyphLayerScene')
      await page().evaluate(async (ids) => {
        await window.openPencil?.getStore?.().loadFontsForNodes(ids)
      }, texts)
      // The family is missing, so its notice shows and moves the canvas: the view goes back.
      await expect(fontNotice(page())).toBeVisible()
      await showView(page(), { zoom: 1, panX: 0, panY: 0 })
      await waitForSettledScene(page())
    },

    /** Whether a copy draws the same pixel above, inside, and below its box, and draws one at all. */
    async keepsInkPastBox(x: number): Promise<boolean> {
      const { y, height } = SAVED_GLYPH_LAYER_BOX
      const [above, inside, below] = await readScenePixels(
        page(),
        [y - 3, y + height / 2, y + height + 3].map((row) => ({
          x: x + SAVED_GLYPH_LAYER_FONT_SIZE / 2,
          y: row
        }))
      )
      const inked = inside.some((channel) => channel !== 255)
      return inked && samePixel(above, inside) && samePixel(below, inside)
    },

    /** How light a copy draws inside its box: the red channel there, 0 for black. */
    async lightness(x: number): Promise<number> {
      const { y, height } = SAVED_GLYPH_LAYER_BOX
      const [inside] = await readScenePixels(page(), [
        { x: x + SAVED_GLYPH_LAYER_FONT_SIZE / 2, y: y + height / 2 }
      ])
      return inside[0]
    }
  }
}
