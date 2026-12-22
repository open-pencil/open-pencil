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

async function openImagePicker(index: number) {
  const swatch = page.getByTestId('fill-picker-swatch').nth(index)
  await swatch.click()
  await expect(page.getByTestId('fill-picker-tab-image')).toBeVisible()
}

async function installImagePaints(
  fills: number,
  strokes: number,
  active?: { paint: 'fills' | 'strokes'; index: number }
) {
  await page.evaluate(
    async ({ fills, strokes, active }) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      const nodeId = [...store.state.selectedIds][0]
      const node = nodeId ? store.graph.getNode(nodeId) : null
      if (!node) throw new Error('Missing selected layer')

      const image = document.createElement('canvas')
      image.width = 80
      image.height = 40
      const context = image.getContext('2d')
      if (!context) throw new Error('Cannot create crop test image')
      context.fillStyle = '#ef4444'
      context.fillRect(0, 0, 40, 40)
      context.fillStyle = '#3b82f6'
      context.fillRect(40, 0, 40, 40)
      const blob = await new Promise<Blob>((resolve, reject) => {
        image.toBlob((result) => {
          if (result) resolve(result)
          else reject(new Error('Cannot encode crop test image'))
        })
      })
      const imageHash = store.storeImage(new Uint8Array(await blob.arrayBuffer()))
      const paint = (index: number, paintList: 'fills' | 'strokes') => {
        const isActive = active?.paint === paintList && active.index === index
        return {
          type: 'IMAGE' as const,
          imageHash,
          imageScaleMode: isActive ? ('CROP' as const) : ('FILL' as const),
          imageTransform: isActive
            ? {
                m00: node.width / (Math.max(node.width / 80, node.height / 40) * 80),
                m01: 0,
                m02: 0.16666666666666663,
                m10: 0,
                m11: node.height / (Math.max(node.width / 80, node.height / 40) * 40),
                m12: 0
              }
            : undefined,
          color: { r: 0, g: 0, b: 0, a: 1 },
          visible: true,
          opacity: 1
        }
      }
      const stroke = (index: number) => ({
        ...paint(index, 'strokes'),
        weight: 1,
        align: 'CENTER' as const
      })
      store.graph.updateNode(node.id, {
        fills: Array.from({ length: fills }, (_, index) => paint(index, 'fills')),
        strokes: Array.from({ length: strokes }, (_, index) => stroke(index))
      })
      if (active)
        store.state.imageCropEdit = { ...active, nodeId: node.id, aspectRatio: 'original' }
      else store.state.imageCropEdit = null
      store.requestRender()
    },
    { fills, strokes, active }
  )
  await canvas.waitForRender()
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
  await canvas.undo()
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

test('crop mode targets one exact image fill and survives closing its picker', async () => {
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await installImagePaints(2, 0)
  await openImagePicker(1)

  await page.getByTestId('fill-picker-image-scale-mode').click()
  await page.getByRole('option', { name: 'Crop', exact: true }).click()

  await expect
    .poll(() =>
      page.evaluate(() => {
        const store = window.openPencil?.getStore?.()
        const nodeId = store && [...store.state.selectedIds][0]
        const node = nodeId ? store.graph.getNode(nodeId) : null
        return {
          edit: store?.state.imageCropEdit,
          first: node?.fills[0]?.imageScaleMode,
          second: node?.fills[1]?.imageScaleMode
        }
      })
    )
    .toMatchObject({
      edit: { paint: 'fills', index: 1, aspectRatio: 'original' },
      first: 'FILL',
      second: 'CROP'
    })

  await page.keyboard.press('Escape')
  await expect(page.locator('[data-picker-content]')).toHaveCount(0)
  await expect
    .poll(() => page.evaluate(() => window.openPencil?.getStore?.().state.imageCropEdit))
    .toMatchObject({ paint: 'fills', index: 1 })

  await openImagePicker(1)
  await page.getByTestId('fill-picker-crop-aspect-ratio').click()
  await page.getByRole('option', { name: '1:1', exact: true }).click()
  await page.getByTestId('fill-picker-crop-image').click()
  await expect(page.getByTestId('fill-picker-crop-controls')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => window.openPencil?.getStore?.().state.imageCropEdit))
    .toMatchObject({ paint: 'fills', index: 1, aspectRatio: 1 })
})

test('crop mode targets the selected stroke image paint', async () => {
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await installImagePaints(0, 2)
  await openImagePicker(1)

  await page.getByTestId('fill-picker-image-scale-mode').click()
  await page.getByRole('option', { name: 'Crop', exact: true }).click()

  await expect
    .poll(() =>
      page.evaluate(() => {
        const store = window.openPencil?.getStore?.()
        const nodeId = store && [...store.state.selectedIds][0]
        const node = nodeId ? store.graph.getNode(nodeId) : null
        return {
          edit: store?.state.imageCropEdit,
          first: node?.strokes[0]?.imageScaleMode,
          second: node?.strokes[1]?.imageScaleMode
        }
      })
    )
    .toMatchObject({
      edit: { paint: 'strokes', index: 1 },
      first: 'FILL',
      second: 'CROP'
    })
})

test('crop handle presses keep open only the exact crop target picker', async () => {
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await installImagePaints(2, 0, { paint: 'fills', index: 1 })

  await openImagePicker(0)
  await canvas.click(100, 100)
  await expect(page.locator('[data-picker-content]')).toHaveCount(0)
  await expect
    .poll(() => page.evaluate(() => window.openPencil?.getStore?.().state.imageCropEdit))
    .toMatchObject({ paint: 'fills', index: 1 })

  await openImagePicker(1)
  await canvas.click(100, 100)
  await expect(page.locator('[data-picker-content]')).toBeVisible()
})

test('crop controls batch zoom and fit as picker edits', async () => {
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await installImagePaints(1, 0, { paint: 'fills', index: 0 })
  await openImagePicker(0)
  const controls = page.getByTestId('fill-picker-crop-controls')
  await expect(controls).toBeVisible()
  const transform = () =>
    page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      const id = store && [...store.state.selectedIds][0]
      return id ? store.graph.getNode(id)?.fills[0]?.imageTransform : null
    })
  const original = await transform()
  expect(original).not.toBeNull()

  await canvas.clearHistory()
  await canvas.dragNumberField(page.getByTestId('fill-picker-crop-zoom'), 30)
  await expect.poll(transform).not.toEqual(original)
  await expect(page.getByRole('spinbutton', { name: 'Crop zoom', exact: true })).toHaveAttribute(
    'aria-valuenow',
    '130'
  )
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(transform).toEqual(original)

  await canvas.clearHistory()
  const zoomInput = page.getByRole('spinbutton', { name: 'Crop zoom', exact: true })
  await zoomInput.click()
  await zoomInput.press('ControlOrMeta+a')
  await zoomInput.pressSequentially('140')
  await zoomInput.press('Enter')
  await expect.poll(transform).not.toEqual(original)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(transform).toEqual(original)

  await canvas.clearHistory()
  await page.getByTestId('fill-picker-crop-fit').click()
  await expect.poll(transform).not.toEqual(original)
  const fitted = await transform()
  await page.getByTestId('fill-picker-crop-fit').click()
  await expect.poll(transform).toEqual(fitted)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(transform).toEqual(original)
})

test('crop aspect ratio is runtime state and crop rotation is one picker edit', async () => {
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await installImagePaints(1, 0, { paint: 'fills', index: 0 })
  await openImagePicker(0)
  const transform = () =>
    page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      const id = store && [...store.state.selectedIds][0]
      return id ? store.graph.getNode(id)?.fills[0]?.imageTransform : null
    })
  const original = await transform()

  await canvas.clearHistory()
  await page.getByTestId('fill-picker-crop-aspect-ratio').click()
  await page.getByRole('option', { name: '1:1', exact: true }).click()
  await expect
    .poll(() => page.evaluate(() => window.openPencil?.getStore?.().state.imageCropEdit))
    .toMatchObject({ aspectRatio: 1 })
  expect(await transform()).toEqual(original)

  await page.getByTestId('fill-picker-crop-rotate').click()
  await expect.poll(transform).not.toEqual(original)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(transform).toEqual(original)
})
