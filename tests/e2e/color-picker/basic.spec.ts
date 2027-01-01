import type { Page } from '@playwright/test'

import { parseOkHCLPayload } from '@open-pencil/scene-graph/color'

import { expect, test, openPage } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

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

async function getSelectedFill() {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const id = [...store.state.selectedIds][0]
    if (!id) return null
    const node = store.graph.getNode(id)
    return node?.fills?.[0] ?? null
  })
}

async function getSelectedFillOkHCL() {
  const value = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const id = [...store.state.selectedIds][0]
    if (!id) return null
    const node = store.graph.getNode(id)
    const entry = node?.pluginData.find(
      (value) => value.pluginId === 'open-pencil' && value.key === 'okhcl'
    )
    return entry?.value ?? null
  })
  const payload = value === null ? null : parseOkHCLPayload(value)
  return payload?.kind === 'fill' && payload.index === 0 ? payload.color : null
}

async function openFillPicker() {
  const solidTab = page.getByTestId('fill-picker-tab-solid')
  if (await solidTab.isVisible().catch(() => false)) return
  const swatch = page.getByTestId('fill-picker-swatch').first()
  await swatch.click()
  await expect(solidTab).toBeVisible()
}

async function chooseFormat(label: 'RGB' | 'HSL' | 'HSB' | 'OkHCL') {
  await page.getByTestId('color-format-select').click()
  await page.getByRole('option', { name: label, exact: true }).click()
}

async function dragSlider(testId: string, ratio: number) {
  const slider = page.getByTestId(testId).locator(':scope > [data-orientation="horizontal"]')
  const box = await slider.boundingBox()
  if (!box) throw new Error(`Missing slider: ${testId}`)
  await slider.click({
    position: {
      x: Math.max(2, Math.min(box.width - 2, box.width * ratio)),
      y: box.height / 2
    }
  })
  await canvas.waitForRender()
}

test('rgb hue slider updates selected fill color', async () => {
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await canvas.waitForRender()

  await openFillPicker()
  const before = await getSelectedFill()
  await dragSlider('color-slider-hue', 0.65)
  const after = await getSelectedFill()

  expect(after).not.toBeNull()
  expect(
    before?.color.r !== after?.color.r ||
      before?.color.g !== after?.color.g ||
      before?.color.b !== after?.color.b
  ).toBe(true)
})

test('rgb alpha slider updates fill opacity and alpha', async () => {
  await openFillPicker()
  await dragSlider('color-slider-alpha', 0.3)
  const after = await getSelectedFill()

  expect(after).not.toBeNull()
  expect(after?.opacity).toBeLessThan(1)
  expect(after?.color.a).toBeCloseTo(after?.opacity ?? 0, 3)
})

test('hsl saturation slider changes saturation', async () => {
  await openFillPicker()
  await chooseFormat('HSL')
  const before = await getSelectedFill()
  await dragSlider('color-slider-hsl-s', 0.2)
  const after = await getSelectedFill()

  expect(after).not.toBeNull()
  expect(
    before?.color.r !== after?.color.r ||
      before?.color.g !== after?.color.g ||
      before?.color.b !== after?.color.b
  ).toBe(true)
})

test('hsl lightness slider changes color independently', async () => {
  await openFillPicker()
  await chooseFormat('HSL')
  const before = await getSelectedFill()
  await dragSlider('color-slider-hsl-l', 0.8)
  const after = await getSelectedFill()

  expect(after).not.toBeNull()
  expect(
    before?.color.r !== after?.color.r ||
      before?.color.g !== after?.color.g ||
      before?.color.b !== after?.color.b
  ).toBe(true)
})

test('hsb saturation and brightness sliders both affect fill color', async () => {
  await openFillPicker()
  await chooseFormat('HSB')

  const beforeS = await getSelectedFill()
  await dragSlider('color-slider-hsb-s', 0.75)
  const afterS = await getSelectedFill()
  expect(afterS).not.toBeNull()
  expect(
    beforeS?.color.r !== afterS?.color.r ||
      beforeS?.color.g !== afterS?.color.g ||
      beforeS?.color.b !== afterS?.color.b
  ).toBe(true)

  const beforeB = await getSelectedFill()
  await dragSlider('color-slider-hsb-b', 0.9)
  const afterB = await getSelectedFill()
  expect(afterB).not.toBeNull()
  expect(
    beforeB?.color.r !== afterB?.color.r ||
      beforeB?.color.g !== afterB?.color.g ||
      beforeB?.color.b !== afterB?.color.b
  ).toBe(true)
})

test('gradient stops support keyboard nudging and removal', async () => {
  await openFillPicker()
  const gradientTab = page.getByTestId('fill-picker-tab-gradient')
  await gradientTab.click()
  await expect(gradientTab).toHaveAttribute('data-active', 'true')
  await page.getByTestId('fill-picker-add-stop').click()

  const stops = page.getByTestId('fill-picker-gradient-bar').getByRole('slider')
  await expect(stops).toHaveCount(3)
  const first = stops.first()
  await first.focus()
  const before = Number(await first.getAttribute('aria-valuenow'))
  await first.press('ArrowRight')
  await expect(first).toHaveAttribute('aria-valuenow', String(Math.min(100, before + 1)))
  await first.press('Delete')
  await expect(stops).toHaveCount(2)
})

test('in-place gradient and mesh conversion activates canvas editing immediately', async () => {
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await canvas.waitForRender()
  await openFillPicker()

  await page.getByTestId('fill-picker-tab-gradient').click()
  await expect
    .poll(() => page.evaluate(() => window.openPencil?.getStore?.().state.gradientEdit))
    .toMatchObject({ paint: 'fills', index: 0, stop: 0 })

  await page.getByTestId('fill-picker-tab-mesh').click()
  await expect
    .poll(() => page.evaluate(() => window.openPencil?.getStore?.().state.meshEdit))
    .toMatchObject({ paint: 'fills', index: 0, point: 0 })
  expect(await page.evaluate(() => window.openPencil?.getStore?.().state.gradientEdit)).toBeNull()
})

test('okhcl channels preserve intent metadata while updating the fill', async () => {
  await openFillPicker()
  await page.getByTestId('fill-picker-tab-solid').click()
  await chooseFormat('OkHCL')

  await dragSlider('color-slider-okhcl-c', 0.6)
  const afterChroma = await getSelectedFill()
  const chromaIntent = await getSelectedFillOkHCL()
  expect(afterChroma).not.toBeNull()
  expect(chromaIntent?.c).toBeGreaterThan(0)

  await dragSlider('color-slider-okhcl-l', 0.75)
  const lightnessIntent = await getSelectedFillOkHCL()
  expect(lightnessIntent?.l).toBeCloseTo(0.75, 1)
  expect(lightnessIntent?.c).toBeCloseTo(chromaIntent?.c ?? 0, 3)
})

test('switching paint types keeps the tab row where it was', async () => {
  // Tall enough for every type to fit below the swatch, the image's adjustments included; one that
  // does not is shifted up to fit.
  const viewport = page.viewportSize()
  await page.setViewportSize({ width: viewport?.width ?? 1280, height: 1200 })
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await canvas.waitForRender()
  await openFillPicker()
  // Measured once the picker has finished scaling in.
  await page
    .getByTestId('fill-picker-tab-solid')
    .evaluate((tab) =>
      Promise.all(
        (tab.closest('[data-picker-content]')?.getAnimations() ?? []).map((a) => a.finished)
      )
    )
  const tabRow = async () => {
    const box = await page.getByTestId('fill-picker-tab-solid').boundingBox()
    if (!box) throw new Error('Missing paint type tabs')
    return box.y
  }
  const at = await tabRow()

  // Each type is a different height; the picker opened for Solid keeps its top for the others.
  for (const type of ['image', 'shader', 'solid']) {
    await page.getByTestId(`fill-picker-tab-${type}`).click()
    await expect(page.getByTestId(`fill-picker-tab-${type}`)).toHaveAttribute('data-active', 'true')
    expect(await tabRow()).toBeCloseTo(at, 0)
  }
  if (viewport) await page.setViewportSize(viewport)
})

test('a gradient stop’s colour opens a picker beside this one, and one undo puts it back', async () => {
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await canvas.waitForRender()
  await openFillPicker()
  await page.getByTestId('fill-picker-tab-gradient').click()
  await expect(page.getByTestId('color-slider-hue')).toHaveCount(0)
  const stops = async () => (await getSelectedFill())?.gradientStops ?? []
  await expect.poll(async () => (await stops()).length).toBe(2)
  await canvas.clearHistory()
  const before = await stops()

  const picker = page.locator('[data-picker-content]')
  await picker.first().getByRole('button', { name: 'Edit color' }).last().click()
  await expect(picker).toHaveCount(2)
  // Measured once the stop's picker has finished scaling in.
  await picker
    .last()
    .evaluate((element) =>
      Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished))
    )
  const [outer, stop] = await Promise.all([
    picker.first().boundingBox(),
    picker.last().boundingBox()
  ])
  if (!outer || !stop) throw new Error('Missing pickers')
  expect(stop.x + stop.width).toBeLessThanOrEqual(outer.x)
  // Their bottom edges line up, as Figma's do, whichever stop opened it.
  expect(stop.y + stop.height).toBeCloseTo(outer.y + outer.height, 0)

  await dragSlider('color-slider-hue', 0.4)
  await expect.poll(async () => (await stops())[1].color).not.toEqual(before[1].color)
  expect((await stops())[0]).toEqual(before[0])

  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+z')
  await canvas.waitForRender()
  await expect.poll(stops).toEqual(before)
})

test('a press in the picker while a list in it is open closes only the list', async () => {
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await canvas.waitForRender()
  await openFillPicker()
  await page.getByTestId('color-format-select').click()
  const list = page.getByRole('listbox')
  await expect(list).toBeVisible()
  // Pressed once the list has finished opening, as a person would.
  await list.evaluate((element) =>
    Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished))
  )

  // Over the canvas, which takes context-menu presses, the press must not reach it.
  const picker = page.locator('[data-picker-content]')
  const box = await picker.boundingBox()
  if (!box) throw new Error('Missing picker')
  await page.mouse.click(box.x + box.width - 24, box.y + 24)

  await expect(page.getByRole('option')).toHaveCount(0)
  await expect(picker).toBeVisible()
  expect(await getSelectedFill()).not.toBeNull()
})
