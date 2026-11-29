import { expect, test, type Page } from '@playwright/test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { CanvasHelper } from '#tests/helpers/canvas'
import { openAppMenu } from '#tests/helpers/menu'

const SCREEN = { width: 390, height: 800, gap: 110, count: 6 }

/** A row of phone screens, the view fitted to the first one. */
async function addScreens(page: Page) {
  await page.evaluate((screen) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const pageId = store.state.currentPageId
    for (let index = 0; index < screen.count; index++) {
      const frame = store.graph.createNode('FRAME', pageId, {
        name: `Screen ${index + 1}`,
        x: index * (screen.width + screen.gap),
        y: 0,
        width: screen.width,
        height: screen.height
      })
      store.graph.createNode('RECTANGLE', frame.id, {
        width: screen.width,
        height: 120,
        fills: [
          { type: 'SOLID', color: { r: 0.25, g: 0.55, b: 0.95, a: 1 }, opacity: 1, visible: true }
        ]
      })
    }
    store.requestRender()
    store.zoomToBounds(0, 0, screen.width, screen.height)
  }, SCREEN)
}

/** The page point at the centre of the canvas. */
function viewCenter(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    const area = document.querySelector('[data-test-id="canvas-area"]')
    if (!store || !area) throw new Error('OpenPencil canvas not initialized')
    const { panX, panY, zoom } = store.state
    return {
      x: (area.clientWidth / 2 - panX) / zoom,
      y: (area.clientHeight / 2 - panY) / zoom
    }
  })
}

test('View › Minimap shows the page and moves the canvas from it', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()
  await addScreens(page)

  const minimap = page.getByTestId('canvas-minimap')
  await expect(minimap).toHaveCount(0)

  const view = await openAppMenu(page, 'View')
  const toggle = view.getByRole('menuitemcheckbox', { name: 'Minimap' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(minimap).toBeVisible()

  // Pressing the last screen on the map centres the canvas on it.
  const box = expectDefined(await minimap.boundingBox(), 'minimap bounds')
  await page.mouse.click(box.x + box.width - 24, box.y + box.height / 2)
  const lastScreen = (SCREEN.count - 1) * (SCREEN.width + SCREEN.gap)
  await expect.poll(async () => (await viewCenter(page)).x).toBeGreaterThan(lastScreen)

  // Dragging the viewport rectangle moves the canvas with it.
  const before = await viewCenter(page)
  const rectangle = expectDefined(
    await page.getByTestId('canvas-minimap-viewport').boundingBox(),
    'viewport rectangle bounds'
  )
  const start = { x: rectangle.x + rectangle.width / 2, y: rectangle.y + rectangle.height / 2 }
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x - 40, start.y, { steps: 4 })
  await page.mouse.up()
  const after = await viewCenter(page)
  expect(after.x).toBeLessThan(before.x - SCREEN.width)
  expect(after.y).toBeCloseTo(before.y, 0)

  await (await openAppMenu(page, 'View')).getByRole('menuitemcheckbox', { name: 'Minimap' }).click()
  await expect(minimap).toHaveCount(0)

  canvas.assertNoErrors()
})
