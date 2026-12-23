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

    /**
     * Recolours the last screen, out of view at 100%, and goes on editing it more often than the
     * minimap's rest, as an agent writing does; returns whether the map shows the new colour
     * before the edits stop.
     */
    showsEditsUnderWay() {
      return page().evaluate(async () => {
        const store = window.openPencil?.getStore?.()
        const map = document.querySelector<HTMLCanvasElement>(
          '[data-test-id="canvas-minimap"] canvas'
        )
        const context = map?.getContext('2d')
        if (!store || !map || !context) throw new Error('OpenPencil minimap not initialized')
        const screen = store.graph.getChildren(store.state.currentPageId).at(-1)
        if (!screen) throw new Error('The page has no screens')
        const showsRed = () => {
          const { data } = context.getImageData(0, 0, map.width, map.height)
          for (let at = 0; at < data.length; at += 4) {
            if (data[at] > data[at + 1] + 100 && data[at] > data[at + 2] + 100) return true
          }
          return false
        }
        const EDITS = 60
        for (let edit = 0; edit < EDITS; edit++) {
          const color = { r: 1, g: (edit % 2) / 50, b: 0, a: 1 }
          store.graph.updateNode(screen.id, {
            fills: [{ type: 'SOLID', color, visible: true, opacity: 1 }]
          })
          store.requestRender()
          await new Promise((resolve) => {
            setTimeout(resolve, 100)
          })
          if (showsRed()) return true
        }
        return false
      })
    },

    /** Turns the open document into a deck. */
    makeDeck() {
      return page().evaluate(() => window.openPencil?.getStore?.().setDocumentKind('slides'))
    }
  }
}
