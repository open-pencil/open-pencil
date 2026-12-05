import { expectDefined } from '@open-pencil/test-support/assert'

import { expect, openContext, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { layerDriver } from '#tests/helpers/canvas/layers'
import { getUndoLabel } from '#tests/helpers/code-panel'

test('touch cancellation discards a rectangle in progress', async ({ browser, baseURL }) => {
  const context = await openContext(browser, { baseURL, hasTouch: true })
  try {
    const page = await context.newPage()
    await page.goto('/?test&no-chrome&no-rulers')
    const canvas = new CanvasHelper(page)
    await canvas.waitForInit()
    await page.keyboard.press('r')
    const bounds = expectDefined(await canvas.canvas.boundingBox(), 'canvas bounds')
    const session = await context.newCDPSession(page)
    const point = { x: bounds.x + 200, y: bounds.y + 160, id: 1 }
    const end = { ...point, x: point.x + 80, y: point.y + 60 }

    const layers = layerDriver(() => page)
    expect(await layers.rootLayerTypes()).toEqual([])
    expect(await getUndoLabel(page)).toBeNull()
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
    expect(await layers.rootLayerTypes()).toEqual([])
    expect(await getUndoLabel(page)).toBeNull()

    await page.keyboard.press('r')
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    expect(await layers.rootLayerTypes()).toEqual(['RECTANGLE'])
    expect(await getUndoLabel(page)).not.toBeNull()
  } finally {
    await context.close()
  }
})

test('touch cancellation clears the selection marquee', async ({ browser, baseURL }) => {
  const context = await openContext(browser, { baseURL, hasTouch: true })
  try {
    const page = await context.newPage()
    await page.goto('/?test&no-chrome&no-rulers')
    const canvas = new CanvasHelper(page)
    await canvas.waitForInit()
    const bounds = expectDefined(await canvas.canvas.boundingBox(), 'canvas bounds')
    const session = await context.newCDPSession(page)
    const start = { x: bounds.x + 160, y: bounds.y + 140, id: 1 }
    const end = { ...start, x: start.x + 100, y: start.y + 90 }

    expect(await canvas.hasMarquee()).toBe(false)
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] })
    expect(await canvas.hasMarquee()).toBe(true)
    await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
    expect(await canvas.hasMarquee()).toBe(false)
  } finally {
    await context.close()
  }
})
