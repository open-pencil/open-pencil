import type { Page } from '@playwright/test'

import { writeAseFile } from '@open-pencil/sprite'
import {
  aseFile,
  aseFrame,
  aseImageCel,
  aseLayer,
  rgbaPixels
} from '@open-pencil/test-support/sprite/ase'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { dropOnCanvas } from '#tests/helpers/canvas/drop'

/** The view the sprite is drawn in: 10 screen pixels per sprite pixel, 100 from the corner. */
const VIEW = { zoom: 10, panX: 100, panY: 100 }

/** Where the middle of sprite pixel `x`, `y` is on the canvas. */
const at = (x: number, y: number) => ({
  x: VIEW.panX + (x + 0.5) * VIEW.zoom,
  y: VIEW.panY + (y + 0.5) * VIEW.zoom
})

/** Opens a 16 by 16 sprite with a blue Back layer under an empty Ink layer, as dropped from disk. */
async function openSprite(page: Page): Promise<CanvasHelper> {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const file = aseFile({
    width: 16,
    height: 16,
    layers: [aseLayer('Back'), aseLayer('Ink')],
    frames: [
      aseFrame([aseImageCel(0, 16, 4, rgbaPixels(64, { r: 0, g: 0, b: 255, a: 255 }), { y: 12 })])
    ]
  })
  await dropOnCanvas(page, [{ name: 'ink.aseprite', bytes: [...writeAseFile(file)] }])
  await expect(page.getByRole('tab', { name: 'ink' })).toHaveAttribute('aria-selected', 'true')
  // Opened once it is named and prepared, fitted to the canvas; the test's view goes on after.
  await page.waitForFunction(() => {
    const store = window.openPencil?.getStore?.()
    return store?.state.documentName === 'ink' && store.state.preparation === null
  })
  await canvas.setView(VIEW)
  return canvas
}

/** Where a layer's cel sits and how large it is, in sprite pixels, or null when it has none. */
function cel(page: Page, name: string) {
  return page.evaluate((layerName) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const [sprite] = store.graph.getChildren(store.state.currentPageId)
    const layer =
      sprite && store.graph.getChildren(sprite.id).find((node) => node.name === layerName)
    if (!layer?.fills.length) return null
    return { x: layer.x, y: layer.y, width: layer.width, height: layer.height }
  }, name)
}

test('a pixel document offers the pencil, eraser, and paint bucket', async ({ page }) => {
  await openSprite(page)
  const toolbar = page.getByTestId('toolbar')
  for (const name of ['Pencil', 'Eraser', 'Paint bucket']) {
    await expect(toolbar.getByRole('button', { name, exact: true })).toBeVisible()
  }
})

test('the pencil draws along the pointer into the top layer, and undo takes the stroke back', async ({
  page
}) => {
  const canvas = await openSprite(page)
  await canvas.pressKey('b')
  const from = at(2, 2)
  const to = at(9, 2)
  await canvas.drag(from.x, from.y, to.x, to.y)
  await expect.poll(() => cel(page, 'Ink')).toEqual({ x: 2, y: 2, width: 8, height: 1 })
  await canvas.undo()
  await expect.poll(() => cel(page, 'Ink')).toBeNull()
})

test('Shift-click draws a line on, the eraser clears, and the bucket fills one area', async ({
  page
}) => {
  const canvas = await openSprite(page)
  await canvas.pressKey('b')
  const start = at(0, 5)
  await canvas.click(start.x, start.y)
  const end = at(15, 5)
  await page.keyboard.down('Shift')
  await canvas.click(end.x, end.y)
  await page.keyboard.up('Shift')
  await expect.poll(() => cel(page, 'Ink')).toEqual({ x: 0, y: 5, width: 16, height: 1 })

  await canvas.pressKey('e')
  const left = at(0, 5)
  const middle = at(7, 5)
  await canvas.drag(left.x, left.y, middle.x, middle.y)
  await expect.poll(() => cel(page, 'Ink')).toEqual({ x: 8, y: 5, width: 8, height: 1 })

  // Above the line, the Ink layer is clear from edge to edge, so the bucket fills all of it.
  await canvas.pressKey('g')
  const above = at(3, 2)
  await canvas.click(above.x, above.y)
  await expect.poll(() => cel(page, 'Ink')).toEqual({ x: 0, y: 0, width: 16, height: 16 })
})

test('Alt-click with a pixel tool picks the color under the pointer', async ({ page }) => {
  const canvas = await openSprite(page)
  await canvas.pressKey('b')
  const blue = at(4, 13)
  await page.keyboard.down('Alt')
  await canvas.click(blue.x, blue.y)
  await page.keyboard.up('Alt')
  await expect
    .poll(() => page.evaluate(() => window.openPencil?.getStore?.().state.pixelColor))
    .toEqual({ r: 0, g: 0, b: 1, a: 1 })
  await expect.poll(() => cel(page, 'Ink')).toBeNull()
})

test('the timeline shows the sprite’s layers, and a frame’s cel shows it without changing the document', async ({
  page
}) => {
  await openSprite(page)
  const timeline = page.getByTestId('motion-timeline')
  await expect(timeline.getByRole('listitem')).toHaveText(['Ink', 'Back'])
  await timeline.getByRole('button', { name: 'Frame 1' }).first().click()
  await expect
    .poll(() =>
      page.evaluate(() => {
        const store = window.openPencil?.getStore?.()
        return { time: store?.state.motionPlayhead?.time, undo: store?.undo.canUndo }
      })
    )
    .toEqual({ time: 0, undo: false })
})

test('a new pixel document opens fitted to its sprite, on checks the pencil draws on', async ({
  page
}) => {
  await page.goto('/?recent-files')
  await page.getByTestId('home-new-pixel').click()
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  // Fitted: the 32 by 32 sprite fills the view, rather than a corner of it at 100%.
  await expect
    .poll(() => page.evaluate(() => window.openPencil?.getStore?.().state.zoom ?? 0))
    .toBeGreaterThan(4)
  await canvas.setView(VIEW)
  await canvas.pressKey('b')
  const from = at(4, 4)
  const to = at(20, 12)
  await canvas.drag(from.x, from.y, to.x, to.y)
  await canvas.waitForRender()
  canvas.assertNoErrors()
  expect(await canvas.screenshotCanvasRegion(440, 440)).toMatchSnapshot('new-sprite-checks.png', {
    maxDiffPixelRatio: 0,
    threshold: 0
  })
})

test('the paint bucket shows the area it would fill under the pointer, and nothing once away', async ({
  page
}) => {
  const canvas = await openSprite(page)
  await canvas.pressKey('g')
  // Over the empty rows above Back's blue: the whole of them, in half-alpha black.
  const over = at(5, 5)
  await canvas.hover(over.x, over.y)
  await canvas.waitForRender()
  canvas.assertNoErrors()
  expect(await canvas.screenshotCanvasRegion(300, 300)).toMatchSnapshot('fill-preview.png', {
    maxDiffPixelRatio: 0,
    threshold: 0
  })
  await expect.poll(() => cel(page, 'Ink')).toBeNull()
  // Off the canvas, over the panels.
  await page.mouse.move(5, 5)
  await expect
    .poll(() => page.evaluate(() => window.openPencil?.getStore?.().state.pixelFillPreview ?? null))
    .toBeNull()
})
