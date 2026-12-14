import { expectDefined } from '@open-pencil/test-support/assert'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'

const editor = useEditorSetup()

test('keeps middle-button panning active beyond the canvas edge', async () => {
  const { page, canvas } = editor
  const bounds = expectDefined(await canvas.canvas.boundingBox(), 'canvas bounds')
  const edge = Math.floor(bounds.x + bounds.width)
  const y = Math.round(bounds.y + bounds.height / 2)
  const start = edge - 40
  const outside = edge + 36
  const hitCanvas = (x: number) =>
    page.evaluate(({ x, y }) => document.elementFromPoint(x, y) instanceof HTMLCanvasElement, {
      x,
      y
    })
  const panX = () =>
    page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Editor not initialized')
      return store.state.panX
    })

  expect(await hitCanvas(start)).toBe(true)
  expect(await hitCanvas(outside)).toBe(false)
  await page.mouse.move(start, y)
  const before = await panX()
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(start + 12, y)
  expect(await panX()).toBeCloseTo(before + 12)
  await page.mouse.move(outside, y)
  const during = await panX()
  await page.mouse.up({ button: 'middle' })
  await page.mouse.move(start, y)
  expect(await panX()).toBeCloseTo(during)
  expect(during).toBeCloseTo(before + outside - start)
})
