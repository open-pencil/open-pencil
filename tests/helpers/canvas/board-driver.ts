import type { Page } from '@playwright/test'

import { expect } from '#tests/e2e/fixtures'

/**
 * Whether the canvas has resized to span the window, as it does once a board's panels close. It
 * resizes a frame after its box does, writing its width and moving the view in one step, so its
 * own width says the view has moved too.
 */
function canvasFillsWindow(page: Page): Promise<boolean> {
  return page
    .getByTestId('canvas-element')
    .evaluate((canvas) => canvas.style.width === `${window.innerWidth}px`)
}

/** A FigJam board in the open document: its kind, its page, and the view it shows. */
export function boardDriver(page: () => Page) {
  /** Whether the design showed its panels before the board opened, to show them again after. */
  let designPanels = true
  return {
    /**
     * Makes the open document a board on FigJam's #F5F5F5 page, as New board starts one. A board
     * shows no panels: they close as it opens, the canvas takes their room, and the view moves to
     * keep the page in place. Setup waits until it has, so a view set next stays put.
     */
    async open() {
      designPanels = !(await canvasFillsWindow(page()))
      await page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        store.setDocumentKind('board')
        store.state.pageColor = { r: 245 / 255, g: 245 / 255, b: 245 / 255, a: 1 }
        store.requestRender()
      })
      await expect.poll(() => canvasFillsWindow(page())).toBe(true)
    },

    /**
     * Makes the open document a design again, which shows its panels again if it showed them
     * before, for the tests after; it waits until they are back, as `open` waits for them to go.
     */
    async close() {
      await page().evaluate(() => {
        window.openPencil?.getStore?.().setDocumentKind('design')
      })
      await expect.poll(() => canvasFillsWindow(page())).toBe(!designPanels)
    },

    /** Shows the panels a board hides, from the canvas's button, once the canvas has made room. */
    async showPanels() {
      await page().getByTestId('editor-show-ui').click()
      await expect.poll(() => canvasFillsWindow(page())).toBe(false)
    },

    /** Shows the board at `zoom` with the canvas origin at the view's top-left corner. */
    async showAt(zoom: number) {
      await page().evaluate((zoom) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        store.state.zoom = zoom
        store.state.panX = 0
        store.state.panY = 0
        store.requestRender()
      }, zoom)
    },

    /** Setup: a checklist text at canvas `x`,`y`, its boxes hung outside it when `hanging`. */
    async addChecklist(x: number, y: number, hanging: boolean): Promise<string> {
      return page().evaluate(
        ({ x, y, hanging }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('OpenPencil store not initialized')
          const text = store.graph.createNode('TEXT', store.state.currentPageId, {
            x,
            y,
            width: 200,
            height: 48,
            fontSize: 16,
            text: 'Pay\nShip',
            hangingList: hanging,
            textParagraphs: [
              { listType: 'CHECKLIST', indentation: 1 },
              { listType: 'CHECKLIST', indentation: 1 }
            ]
          })
          store.requestRender()
          return text.id
        },
        { x, y, hanging }
      )
    },

    /** Probe: whether each item of a checklist text is ticked. */
    async ticks(id: string): Promise<boolean[]> {
      return page().evaluate((id) => {
        const node = window.openPencil?.getStore?.().graph.getNode(id)
        if (!node) throw new Error(`Missing text ${id}`)
        return node.textParagraphs.map((paragraph) => paragraph.checked === true)
      }, id)
    },

    /** Probe: the words of the text being typed into, and each paragraph's list style. */
    async editedText() {
      return page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        const id = store?.state.editingTextId
        const node = id ? store.graph.getNode(id) : undefined
        if (!node) throw new Error('No text is being edited')
        return { text: node.text, paragraphs: node.textParagraphs }
      })
    },

    /** Adds a rectangle, which a board keeps though its tools draw none. */
    async addRectangle(x: number, y: number, width: number, height: number) {
      await page().evaluate(
        ({ x, y, width, height }) => {
          window.openPencil?.getStore?.().createShape('RECTANGLE', x, y, width, height)
        },
        { x, y, width, height }
      )
    },

    /** Adds a text layer or a section at canvas `x`,`y` and selects it. */
    async addSelected(
      type: 'TEXT' | 'SECTION',
      x: number,
      y: number,
      width: number,
      height: number
    ) {
      await page().evaluate(
        ({ type, x, y, width, height }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('OpenPencil store not initialized')
          const id = store.createShape(type, x, y, width, height)
          if (type === 'TEXT') store.graph.updateNode(id, { text: 'Board text' })
          store.select([id])
          store.requestRender()
        },
        { type, x, y, width, height }
      )
    },

    /** Selects every layer on the board's page. */
    async selectAll() {
      await page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        store.select(store.graph.getChildren(store.state.currentPageId).map((node) => node.id))
      })
    },

    /** The first fill of the selected layer as 0–255 RGB, or null when it has none. */
    async selectedFill() {
      return page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        const id = store ? [...store.state.selectedIds][0] : undefined
        const color = id ? store?.graph.getNode(id)?.fills[0]?.color : undefined
        return color ? [color.r, color.g, color.b].map((c) => Math.round(c * 255)) : null
      })
    },

    /** The types of the layers directly on the board's page, in order. */
    async layerTypes() {
      return page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        return store?.graph.getChildren(store.state.currentPageId).map((node) => node.type)
      })
    }
  }
}
