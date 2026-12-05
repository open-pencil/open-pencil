import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import type * as ExportPreviewScene from '#tests/helpers/canvas/export-preview/scene'
import { layerDriver } from '#tests/helpers/canvas/layers'
import { pageScene } from '#tests/helpers/canvas/page-scene'

test('fits the complete selection into the export preview', async ({ page }) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const ids = await pageScene<typeof ExportPreviewScene>(
    () => page,
    '/tests/helpers/canvas/export-preview/scene.ts'
  ).build('scatteredExportLayers')
  await layerDriver(() => page).select(ids)

  const preview = page.getByTestId('export-preview-toggle')
  await preview.getByRole('button', { name: 'Preview' }).click()
  const image = preview.locator('img')
  await expect(image).toHaveAttribute('src', /^blob:/)
  const pixels = await image.evaluate(async (element: HTMLImageElement) => {
    await element.decode()
    const canvas = document.createElement('canvas')
    canvas.width = element.naturalWidth
    canvas.height = element.naturalHeight
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas 2D is unavailable')
    context.drawImage(element, 0, 0)
    return {
      size: [canvas.width, canvas.height],
      first: Array.from(context.getImageData(4, 4, 1, 1).data),
      last: Array.from(context.getImageData(canvas.width - 5, canvas.height - 5, 1, 1).data),
      gap: context.getImageData(40, 40, 1, 1).data[3]
    }
  })
  expect(pixels).toEqual({
    size: [480, 480],
    first: [255, 0, 0, 255],
    last: [0, 0, 255, 255],
    gap: 0
  })
})

test('keeps a tall export preview within the properties panel', async ({ page }) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const ids = await pageScene<typeof ExportPreviewScene>(
    () => page,
    '/tests/helpers/canvas/export-preview/scene.ts'
  ).build('tallExportLayer')
  await layerDriver(() => page).select(ids)

  const preview = page.getByTestId('export-preview-toggle')
  await preview.getByRole('button', { name: 'Preview' }).click()
  const image = preview.locator('img')
  await expect(image).toHaveAttribute('src', /^blob:/)
  const geometry = await image.evaluate(async (element: HTMLImageElement) => {
    await element.decode()
    return {
      size: [element.naturalWidth, element.naturalHeight],
      displayHeight: element.getBoundingClientRect().height,
      maxHeight: 15 * Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
    }
  })
  expect(geometry.size).toEqual([48, 480])
  expect(geometry.displayHeight).toBeGreaterThan(0)
  expect(geometry.displayHeight).toBeLessThanOrEqual(geometry.maxHeight)
})
