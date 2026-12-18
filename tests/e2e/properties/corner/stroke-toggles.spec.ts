import type { Page } from '@playwright/test'

import { expect, test, openPage } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { propertyField, propertySection } from '#tests/helpers/properties'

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

async function getSelectedNodeFlags() {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const id = [...store.state.selectedIds][0]
    if (!id) return null
    const n = store.graph.getNode(id)
    if (!n) return null
    return {
      type: n.type,
      independentCorners: n.independentCorners,
      independentStrokeWeights: n.independentStrokeWeights
    }
  })
}

async function drawFrame(x: number, y: number, w: number, h: number) {
  await canvas.pressKey('f')
  await canvas.drag(x, y, x + w, y + h)
  await canvas.waitForRender()
}

test('independent corners toggle shows per-corner inputs', async () => {
  await drawFrame(120, 120, 120, 80)
  await canvas.waitForRender()

  const flags = await getSelectedNodeFlags()
  expect(flags?.type).toBe('FRAME')
  expect(flags?.independentCorners).toBe(false)

  const toggle = propertySection(page, 'Appearance').getByRole('button', {
    name: 'Independent corner radii'
  })
  await expect(toggle).toBeVisible()

  await toggle.click()
  await canvas.waitForRender()

  expect((await getSelectedNodeFlags())?.independentCorners).toBe(true)
  const grid = page.locator('[data-corner-grid]')
  await expect(grid).toBeVisible()
  // The four corners, each named, and the smoothing under them.
  for (const name of [
    'Top left radius',
    'Top right radius',
    'Bottom right radius',
    'Bottom left radius'
  ])
    await expect(grid.getByRole('spinbutton', { name })).toBeVisible()
  await expect(grid.getByRole('spinbutton', { name: 'Corner smoothing' })).toBeVisible()

  await toggle.click()
  await canvas.waitForRender()
  await expect(grid).not.toBeVisible()
})

test('multi-selection independent corners toggle is one undo step', async () => {
  await canvas.clearCanvas()
  await drawFrame(80, 80, 100, 70)
  await drawFrame(240, 80, 100, 70)
  await canvas.pressKey('Meta+a')
  await canvas.waitForRender()

  const independentStates = () =>
    page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      return [...store.state.selectedIds].map(
        (id) => store.graph.getNode(id)?.independentCorners ?? null
      )
    })

  const toggle = propertySection(page, 'Appearance').getByRole('button', {
    name: 'Independent corner radii'
  })
  await toggle.click()
  await canvas.waitForRender()
  expect(await independentStates()).toEqual([true, true])

  await canvas.pressKey('Meta+z')
  await canvas.waitForRender()
  expect(await independentStates()).toEqual([false, false])
})

test('stroke sides toggle shows per-side weight inputs', async () => {
  await drawFrame(300, 50, 120, 80)
  await canvas.waitForRender()

  const addStroke = propertySection(page, 'Stroke').getByRole('button', { name: 'Add stroke' })
  await expect(addStroke).toBeVisible()
  await addStroke.click()
  await canvas.waitForRender()

  const toggle = page.locator('[data-property="stroke-sides"]')
  await expect(toggle).toBeVisible({ timeout: 5000 })

  const sectionInputsBefore = await propertySection(page, 'Stroke').getByRole('spinbutton').count()

  await toggle.click()
  await canvas.waitForRender()

  const sectionInputsAfter = await propertySection(page, 'Stroke').getByRole('spinbutton').count()
  expect(sectionInputsAfter).toBeGreaterThan(sectionInputsBefore)

  await toggle.click()
  await canvas.waitForRender()

  const sectionInputsFinal = await propertySection(page, 'Stroke').getByRole('spinbutton').count()
  expect(sectionInputsFinal).toBe(sectionInputsBefore)
})

// Figma strokes each side apart only on rectangles, frames, components, and instances.
test('an ellipse strokes all its sides at one weight, with no sides toggle', async () => {
  await canvas.pressKey('o')
  await canvas.drag(300, 250, 400, 330)
  await canvas.waitForRender()
  expect((await getSelectedNodeFlags())?.type).toBe('ELLIPSE')

  const stroke = propertySection(page, 'Stroke')
  await stroke.getByRole('button', { name: 'Add stroke' }).click()
  await canvas.waitForRender()

  await expect(propertyField(page, 'stroke-weight')).toBeVisible()
  await expect(propertyField(page, 'stroke-sides')).toHaveCount(0)
})
