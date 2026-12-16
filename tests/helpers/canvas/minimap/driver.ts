import type { Page } from '@playwright/test'

import type * as MinimapScene from '#tests/helpers/canvas/minimap/scene'
import { pageScene, showView } from '#tests/helpers/canvas/page-scene'

/** Builds a row of screens for the minimap and reads back where the canvas looks. */
export function minimapDriver(page: () => Page) {
  const scenes = pageScene<typeof MinimapScene>(page, '/tests/helpers/canvas/minimap/scene.ts')
  return {
    minimap: () => page().getByTestId('canvas-minimap'),
    viewportRectangle: () => page().getByTestId('canvas-minimap-viewport'),

    /** Builds the row and shows its first screen at 100%. */
    async build() {
      await scenes.build('createScreenRow')
      await showView(page(), { zoom: 1, panX: 50, panY: 50 })
    },

    /** Builds a frame that draws more than the canvas's tiles can hold, and shows it at 100%. */
    async buildOverflowing() {
      await scenes.build('createOverflowingFrame')
      await showView(page(), { zoom: 1, panX: 50, panY: 50 })
    },

    /** Builds a layer that draws nothing, and shows it at 100%. */
    async buildUndrawn() {
      await scenes.build('createUndrawnLayer')
      await showView(page(), { zoom: 1, panX: 50, panY: 50 })
    },

    /** The page point at the centre of the canvas. */
    viewCenter() {
      return page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        const area = document.querySelector('[data-test-id="canvas-area"]')
        if (!store || !area) throw new Error('OpenPencil canvas not initialized')
        const { panX, panY, zoom } = store.state
        return {
          x: (area.clientWidth / 2 - panX) / zoom,
          y: (area.clientHeight / 2 - panY) / zoom
        }
      })
    },

    /** Turns the open document into a deck. */
    makeDeck() {
      return page().evaluate(() => window.openPencil?.getStore?.().setDocumentKind('slides'))
    }
  }
}
