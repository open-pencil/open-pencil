import type { Page } from '@playwright/test'

import { expect, test, openPage } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { propertySection } from '#tests/helpers/properties'

let page: Page
let canvas: CanvasHelper

test.describe.configure({ mode: 'serial' })

test.beforeAll(async ({ browser }) => {
  page = await openPage(browser)
  await page.goto('/?test')
  canvas = new CanvasHelper(page)
  await canvas.waitForInit()
})

test.afterAll(async () => {
  await page.close()
})

async function drawFrame(x: number, y: number) {
  await canvas.pressKey('f')
  await canvas.drag(x, y, x + 120, y + 80)
  await canvas.waitForRender()
}

async function selectedSmoothing() {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return [...store.state.selectedIds].map(
      (id) => store.graph.getNode(id)?.cornerSmoothing ?? null
    )
  })
}

/** Types a smoothing into the Corner smoothing popover, opening it from its panel button. */
async function fillSmoothing(value: string) {
  const section = propertySection(page, 'Appearance')
  await section.getByRole('button', { name: 'Corner smoothing' }).click()
  const popover = page.getByRole('dialog', { name: 'Corner smoothing' })
  const input = popover.getByRole('spinbutton', { name: 'Corner smoothing' })
  await input.focus()
  await input.fill(value)
  await input.press('Enter')
  await page.keyboard.press('Escape')
  await expect(popover).toBeHidden()
  await canvas.waitForRender()
}

async function showIndependentCorners() {
  await propertySection(page, 'Appearance')
    .getByRole('button', { name: 'Independent corner radii' })
    .click()
  await expect(page.locator('[data-corner-grid]')).toBeVisible()
}

// Figma desktop: a rectangle's smoothing waits behind its independent corners, in a popover the
// button beside the bottom row opens; a line has none.
test("offers smoothing beside a rectangle's independent corners", async () => {
  await drawFrame(100, 100)
  const smoothing = propertySection(page, 'Appearance').getByRole('button', {
    name: 'Corner smoothing'
  })
  await expect(smoothing).toHaveCount(0)

  await showIndependentCorners()
  await expect(smoothing).toBeVisible()

  await canvas.pressKey('l')
  await canvas.drag(300, 100, 420, 160)
  await canvas.waitForRender()
  await expect(smoothing).toHaveCount(0)
})

test('updates normalized smoothing and undoes the committed edit', async () => {
  await drawFrame(100, 240)
  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const id = [...store.state.selectedIds][0]
    if (id) store.updateNode(id, { cornerRadius: 24 })
  })
  await showIndependentCorners()
  await fillSmoothing('75')
  expect(await selectedSmoothing()).toEqual([0.75])

  await canvas.pressKey('Meta+z')
  await canvas.waitForRender()
  expect(await selectedSmoothing()).toEqual([0])
})

test('restores mixed per-node values in one undo step', async () => {
  await canvas.clearCanvas()
  await drawFrame(80, 80)
  await drawFrame(260, 80)
  await canvas.pressKey('Meta+a')
  await canvas.waitForRender()
  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const ids = [...store.state.selectedIds]
    if (ids[0]) store.updateNode(ids[0], { cornerRadius: 20, cornerSmoothing: 0.2 })
    if (ids[1]) store.updateNode(ids[1], { cornerRadius: 20, cornerSmoothing: 0.8 })
  })
  await canvas.waitForRender()

  await fillSmoothing('60')
  expect(await selectedSmoothing()).toEqual([0.6, 0.6])

  await canvas.pressKey('Meta+z')
  await canvas.waitForRender()
  expect(await selectedSmoothing()).toEqual([0.2, 0.8])
})

test('the popover slider shows the smoothing and steps it as one undo step', async () => {
  await canvas.clearCanvas()
  await drawFrame(100, 100)
  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const id = [...store.state.selectedIds][0]
    if (id) store.updateNode(id, { cornerRadius: 24, cornerSmoothing: 0.6 })
  })
  await showIndependentCorners()
  await propertySection(page, 'Appearance')
    .getByRole('button', { name: 'Corner smoothing' })
    .click()
  const slider = page.getByRole('dialog', { name: 'Corner smoothing' }).getByRole('slider')
  await expect(slider).toHaveAttribute('aria-valuenow', '60')

  await slider.press('ArrowRight')
  await expect.poll(selectedSmoothing).toEqual([0.61])
  await page.keyboard.press('Escape')
  await canvas.pressKey('Meta+z')
  await canvas.waitForRender()
  expect(await selectedSmoothing()).toEqual([0.6])
})
