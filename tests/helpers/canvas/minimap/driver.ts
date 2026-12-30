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

    /**
     * Opens another document in place of the row, its page under the same ID and with one red
     * screen, and returns whether the map still shows the row's blue once it is drawn again,
     * before its next picture is taken.
     */
    replaceDocument() {
      return page().evaluate(async () => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        const open = store.graph
        const pageId = store.state.currentPageId
        const Graph = open.constructor as new (nextId: () => string) => typeof open
        // The root and the page take the first two IDs, as in a file that is read again.
        const ids = [open.rootId, pageId]
        const graph = new Graph(() => ids.shift() ?? crypto.randomUUID())
        graph.createNode('RECTANGLE', pageId, {
          width: 390,
          height: 800,
          fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 }]
        })
        store.replaceGraph(graph)
        // One frame for the components to follow the document, and one for the map to draw.
        for (let frame = 0; frame < 2; frame++) {
          await new Promise<void>((resolve) => {
            requestAnimationFrame(() => resolve())
          })
        }
        const map = document.querySelector<HTMLCanvasElement>(
          '[data-test-id="canvas-minimap"] canvas'
        )
        const context = map?.getContext('2d')
        if (!map || !context) return false
        const { data } = context.getImageData(0, 0, map.width, map.height)
        for (let at = 0; at < data.length; at += 4) {
          if (data[at + 2] > data[at] + 60) return true
        }
        return false
      })
    },

    /** Paints the last screen, out of view at 100%, a red that `edit` varies a little. */
    paintLastScreenRed(edit: number) {
      return page().evaluate((step) => {
        const store = window.openPencil?.getStore?.()
        const screen = store?.graph.getChildren(store.state.currentPageId).at(-1)
        if (!store || !screen) throw new Error('The page has no screens')
        const color = { r: 1, g: (step % 2) / 50, b: 0, a: 1 }
        store.graph.updateNode(screen.id, {
          fills: [{ type: 'SOLID', color, visible: true, opacity: 1 }]
        })
        store.requestRender()
      }, edit)
    },

    /** Whether the map shows anything red. */
    showsRed() {
      const map = page().getByTestId('canvas-minimap').locator('canvas')
      return map.evaluate((canvas: HTMLCanvasElement) => {
        const picture = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height)
        return Array.from({ length: canvas.width * canvas.height }, (_, pixel) =>
          picture?.data.subarray(pixel * 4, pixel * 4 + 3)
        ).some((rgb) => rgb && rgb[0] > Math.max(rgb[1], rgb[2]) + 100)
      })
    },

    /** Turns the open document into a deck. */
    makeDeck() {
      return page().evaluate(() => window.openPencil?.getStore?.().setDocumentKind('slides'))
    }
  }
}
