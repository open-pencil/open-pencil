import type { Page, Locator } from '@playwright/test'

import type { Vector } from '@open-pencil/scene-graph/primitives'

import { allowAppBoot, APP_BOOT_TIMEOUT_MS } from '#tests/e2e/fixtures'

import { CanvasPointer } from './canvas/pointer'

export class CanvasHelper extends CanvasPointer {
  readonly page: Page
  readonly canvas: Locator
  readonly errors: string[] = []

  constructor(page: Page) {
    super()
    this.page = page
    this.canvas = page.getByTestId('canvas-area')
    page.on('pageerror', (err) => this.errors.push(err.message))
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return
      this.errors.push(msg.text())
    })
  }

  assertNoErrors() {
    if (this.errors.length > 0) {
      const messages = this.errors.join('\n')
      this.errors.length = 0
      throw new Error(`Browser errors:\n${messages}`)
    }
  }

  /** Probe whether the canvas is drawing a selection marquee. */
  hasMarquee() {
    return this.page.evaluate(() => Boolean(window.openPencil?.getStore?.()?.state.marquee))
  }

  async waitForRender() {
    await this.page.evaluate(() => new Promise(requestAnimationFrame))
  }

  /** Waits for the editor to start, within its own startup budget (`allowAppBoot`). */
  async waitForInit() {
    allowAppBoot()
    const timeout = APP_BOOT_TIMEOUT_MS
    await this.page
      .getByTestId('canvas-element')
      .and(this.page.locator('[data-ready="1"]'))
      .waitFor({ timeout })
    await this.page.getByTestId('canvas-loading').waitFor({ state: 'hidden', timeout })
    await this.page.locator('#loader').waitFor({ state: 'detached', timeout })
    await this.useLightPage()
  }

  /**
   * Canvas specs draw on Figma's light page. Playwright runs the app in its dark theme, where a new
   * document starts on Figma's dark page, so a fresh document (one empty page on that exact
   * background) is switched back; any other document keeps its own. The switch is setup, not an
   * edit, so the document stays saved and closing it asks nothing.
   * `tests/e2e/pages/theme-background.spec.ts` covers the theme.
   */
  async useLightPage() {
    await this.page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) return
      const pages = store.graph.getPages()
      const [first] = pages
      const darkDefault = 0x1e / 255
      const { r, g, b } = store.state.pageColor
      const fresh =
        pages.length === 1 &&
        first.childIds.length === 0 &&
        [r, g, b].every((c) => c === darkDefault)
      if (!fresh) return
      store.setPageColor({ r: 0.96, g: 0.96, b: 0.96, a: 1 })
      store.markDocumentSaved()
    })
  }

  async clearCanvas() {
    // Inside path editing, Select All and Backspace act on the path's points, not the layers.
    await this.pressKey('Escape')
    await this.selectAll()
    await this.pressKey('Backspace')
    await this.waitForRender()
  }

  async pasteSVG(markup: string, x: number, y: number) {
    return this.page.evaluate(
      async ({ markup, x, y }) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        const pasted = await store.pasteSVG(markup, x, y)
        store.clearSelection()
        store.requestRender()
        return pasted
      },
      { markup, x, y }
    )
  }

  async setView(view: { panX: number; panY: number; zoom: number }) {
    await this.page.evaluate((next) => {
      const store = window.openPencil?.getStore?.()
      if (!store) {
        throw new Error('OpenPencil store not initialized')
      }
      Object.assign(store.state, next)
      store.requestRepaint()
    }, view)
    await this.waitForRender()
  }

  async screenPositionOf(point: Vector): Promise<Vector> {
    return this.page.evaluate((scenePoint) => {
      const store = window.openPencil?.getStore?.()
      if (!store) {
        throw new Error('OpenPencil store not initialized')
      }
      const canvas = document.querySelector('[data-test-id="scene-canvas-element"]')
      if (!canvas) {
        throw new Error('scene canvas not found')
      }
      const box = canvas.getBoundingClientRect()
      const { panX, panY, zoom } = store.state
      return {
        x: Math.round(box.x + panX + scenePoint.x * zoom),
        y: Math.round(box.y + panY + scenePoint.y * zoom)
      }
    }, point)
  }

  async screenshotCanvas() {
    return this.canvas.screenshot()
  }

  /** The canvas's top-left region; `mask` covers app UI drawn over it, such as a toolbar. */
  async screenshotCanvasRegion(width = 900, height = 700, mask: Locator[] = []) {
    const box = await this.canvas.boundingBox()
    if (!box) throw new Error('Canvas has no bounding box — is it visible?')
    const viewport = this.page.viewportSize()
    if (!viewport) throw new Error('Viewport unavailable')
    return this.page.screenshot({
      clip: {
        x: box.x,
        y: box.y,
        width: Math.min(width, viewport.width - box.x),
        height: Math.min(height, viewport.height - box.y)
      },
      mask
    })
  }

  async drawRect(x: number, y: number, width: number, height: number) {
    await this.pressKey('r')
    await this.drag(x, y, x + width, y + height)
    await this.waitForRender()
  }

  async drawEllipse(x: number, y: number, width: number, height: number) {
    await this.pressKey('o')
    await this.drag(x, y, x + width, y + height)
    await this.waitForRender()
  }

  async drawSection(x: number, y: number, width: number, height: number) {
    await this.pressKey('Shift+KeyS')
    await this.drag(x, y, x + width, y + height)
    await this.waitForRender()
  }

  async selectTool(
    tool: 'select' | 'frame' | 'section' | 'rectangle' | 'ellipse' | 'text' | 'pen' | 'hand'
  ) {
    const keys: Record<string, string> = {
      select: 'v',
      frame: 'f',
      section: 'Shift+KeyS',
      rectangle: 'r',
      ellipse: 'o',
      text: 't',
      pen: 'p',
      hand: 'h'
    }
    await this.pressKey(keys[tool])
  }

  async deleteSelection() {
    await this.pressKey('Backspace')
    await this.waitForRender()
  }

  async undo() {
    await this.pressKey('ControlOrMeta+z')
    await this.waitForRender()
  }

  async redo() {
    await this.pressKey('ControlOrMeta+Shift+z')
    await this.waitForRender()
  }

  /** As in a freshly opened document: nothing to undo yet. */
  async clearHistory() {
    await this.page.evaluate(() => window.openPencil?.getStore?.().undo.clear())
  }

  async selectAll() {
    await this.pressKey('ControlOrMeta+a')
  }

  async duplicate() {
    await this.pressKey('ControlOrMeta+d')
    await this.waitForRender()
  }

  async marquee(x1: number, y1: number, x2: number, y2: number, steps = 10) {
    await this.drag(x1, y1, x2, y2, steps)
    await this.waitForRender()
  }

  async hover(x: number, y: number) {
    const box = await this.canvasBounds()
    await this.page.mouse.move(box.x + x, box.y + y)
    await this.waitForRender()
  }

  /** Point `locator` at the outer NumberField container, not the inner `<input>`. */
  async dragNumberField(locator: Locator, deltaX: number) {
    await locator.scrollIntoViewIfNeeded()
    const box = await locator.boundingBox()
    if (!box) throw new Error('dragNumberField: element has no bounding box')
    const cx = box.x + box.width / 2
    const cy = box.y + box.height / 2
    await this.page.mouse.move(cx, cy)
    await this.page.mouse.down()
    await this.page.mouse.move(cx + deltaX, cy, { steps: 10 })
    await this.page.mouse.up()
    await this.waitForRender()
  }

  async altDrag(fromX: number, fromY: number, toX: number, toY: number) {
    await this.dragWith('Alt', fromX, fromY, toX, toY)
    await this.waitForRender()
  }

  async shiftDrag(fromX: number, fromY: number, toX: number, toY: number) {
    await this.dragWith('Shift', fromX, fromY, toX, toY)
    await this.waitForRender()
  }

  async dblclick(x: number, y: number) {
    const box = await this.canvasBounds()
    await this.page.mouse.dblclick(box.x + x, box.y + y)
    await this.waitForRender()
  }
}
