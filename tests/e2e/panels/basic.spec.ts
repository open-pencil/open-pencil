import { expectDefined } from '@open-pencil/test-support/assert'

import { expect, test, useEditorSetup, openContext } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
const editor = useEditorSetup('/?test', { clock: true })

test('layers panel resize increases width', async () => {
  const panel = editor.page.getByTestId('layers-panel')
  const before = await panel.boundingBox()
  expect(before).not.toBeNull()

  const handle = editor.page.getByTestId('left-splitter-handle')
  const handleBox = await handle.boundingBox()
  expect(handleBox).not.toBeNull()

  const handleBounds = expectDefined(handleBox, 'splitter handle bounds')
  const beforeBounds = expectDefined(before, 'layers panel bounds')
  const cx = handleBounds.x + handleBounds.width / 2
  const cy = handleBounds.y + handleBounds.height / 2

  await editor.page.mouse.move(cx, cy)
  await editor.page.mouse.down()
  await editor.page.mouse.move(cx + 80, cy, { steps: 10 })
  await editor.page.mouse.up()
  await editor.canvas.waitForRender()

  const after = expectDefined(await panel.boundingBox(), 'resized layers panel bounds')
  expect(after.width).toBeGreaterThan(beforeBounds.width + 40)
  editor.canvas.assertNoErrors()
})

test('panel width persists after page reload', async () => {
  // Past Reka's wait before it saves the panel sizes.
  await editor.page.clock.runFor(300)
  const recordedWidth = expectDefined(
    await editor.page.getByTestId('layers-panel').boundingBox(),
    'persisted layers panel bounds'
  ).width

  await editor.page.reload()
  await editor.canvas.waitForInit()

  const after = expectDefined(
    await editor.page.getByTestId('layers-panel').boundingBox(),
    'reloaded layers panel bounds'
  )
  expect(Math.abs(after.width - recordedWidth)).toBeLessThanOrEqual(2)
  editor.canvas.assertNoErrors()
})

/** Marks the canvases on screen, so a later check can tell whether they are the same elements. */
async function markCanvases() {
  return editor.page.evaluate(() => {
    const canvases = [...document.querySelectorAll('canvas[data-ready="1"]')]
    for (const canvas of canvases) canvas.setAttribute('data-test-kept', '')
    return canvases.length
  })
}

/** The canvases on screen now, and how many of them are the ones marked earlier. */
async function keptCanvases() {
  return editor.page.evaluate(() => ({
    total: document.querySelectorAll('canvas[data-ready="1"]').length,
    kept: document.querySelectorAll('canvas[data-ready="1"][data-test-kept]').length
  }))
}

// Hiding and showing the panels keeps the canvas, with its drawing surfaces, rather than
// starting a new one, which costs every WebGL context it holds.
test('Cmd+Backslash hides panels and keeps the canvas', async () => {
  const shown = await markCanvases()
  await editor.page.keyboard.press('Meta+\\')
  await editor.canvas.waitForRender()

  await expect(editor.page.getByTestId('layers-panel')).not.toBeVisible()
  expect(await keptCanvases()).toEqual({ total: shown, kept: shown })
  editor.canvas.assertNoErrors()
})

test('Cmd+Backslash shows panels again and keeps the canvas', async () => {
  const hidden = await markCanvases()
  await editor.page.keyboard.press('Meta+\\')
  await editor.canvas.waitForRender()

  await expect(editor.page.getByTestId('layers-panel')).toBeVisible()
  expect(await keptCanvases()).toEqual({ total: hidden, kept: hidden })
  editor.canvas.assertNoErrors()
})

test('hiding and showing the panels keeps the drawing where it is on screen', async () => {
  const layer = { x: 120, y: 140 }
  await editor.canvas.setView({ panX: 57, panY: -23, zoom: 1.75 })
  await expect(editor.page.getByTestId('layers-panel')).toBeVisible()
  const shown = await editor.canvas.screenPositionOf(layer)

  await editor.page.keyboard.press('ControlOrMeta+\\')
  await expect(editor.page.getByTestId('layers-panel')).not.toBeVisible()
  await expect.poll(() => editor.canvas.screenPositionOf(layer)).toEqual(shown)

  await editor.page.keyboard.press('ControlOrMeta+\\')
  await expect(editor.page.getByTestId('layers-panel')).toBeVisible()
  await expect.poll(() => editor.canvas.screenPositionOf(layer)).toEqual(shown)
  editor.canvas.assertNoErrors()
})

// The right panel opens at one width on any window, rather than as a share that grows with it.
test('the properties panel reopens at one width on a narrow and a wide window', async ({
  browser,
  baseURL
}) => {
  const context = await openContext(browser, { baseURL, viewport: { width: 1280, height: 900 } })
  try {
    const page = await context.newPage()
    const panel = page.getByTestId('properties-panel')
    const panelWidth = async () =>
      expectDefined(await panel.boundingBox(), 'properties panel bounds').width

    const canvas = new CanvasHelper(page)
    await page.goto('/?test')
    await canvas.waitForInit()
    await expect(panel).toBeVisible()
    const narrow = await panelWidth()
    expect(narrow).toBeGreaterThan(240)
    expect(narrow).toBeLessThan(270)

    // Neither pressing a handle without moving it nor hiding and showing the panels resizes them.
    const handle = expectDefined(
      await page.getByTestId('right-splitter-handle').boundingBox(),
      'right splitter handle bounds'
    )
    await page.mouse.click(handle.x + handle.width / 2, handle.y + handle.height / 2)
    await page.keyboard.press('Meta+\\')
    await page.keyboard.press('Meta+\\')
    await expect(panel).toBeVisible()

    // A fixed width is a repeating share of 1920 px; saved, it would reopen narrower at 1280 px.
    for (const width of [1920, 1280]) {
      await page.setViewportSize({ width, height: 900 })
      await page.reload()
      await canvas.waitForInit()
      await expect(panel).toBeVisible()
      expect(Math.abs((await panelWidth()) - narrow)).toBeLessThanOrEqual(1)
    }
  } finally {
    await context.close()
  }
})

// A width saved as a share of the window leaves the panel narrow in a small one.
test('the zoom stays whole in a narrow properties panel', async ({ browser, baseURL }) => {
  const context = await openContext(browser, {
    baseURL,
    viewport: { width: 1024, height: 700 },
    storageState: {
      cookies: [],
      origins: [
        {
          origin: new URL(expectDefined(baseURL, 'base URL')).origin,
          localStorage: [{ name: 'open-pencil:editor-layout', value: '[18,64,18]' }]
        }
      ]
    }
  })
  try {
    const page = await context.newPage()
    const canvas = new CanvasHelper(page)
    await page.goto('/?test')
    await canvas.waitForInit()

    const panel = expectDefined(
      await page.getByTestId('properties-panel').boundingBox(),
      'properties panel bounds'
    )
    const zoom = expectDefined(
      await page.getByTestId('properties-panel').getByTestId('zoom-dropdown-trigger').boundingBox(),
      'zoom bounds'
    )
    expect(panel.width).toBeLessThan(190)
    expect(zoom.x + zoom.width).toBeLessThanOrEqual(panel.x + panel.width)
  } finally {
    await context.close()
  }
})

test('a keyboard resize survives a reload and hiding the panels', async () => {
  const panel = editor.page.getByTestId('layers-panel')
  const panelWidth = async () =>
    expectDefined(await panel.boundingBox(), 'layers panel bounds').width
  const before = await panelWidth()

  await editor.page.getByTestId('left-splitter-handle').focus()
  await editor.page.keyboard.press('ArrowRight')
  const resized = await panelWidth()
  expect(resized).toBeGreaterThan(before + 2)

  await editor.page.reload()
  await editor.canvas.waitForInit()
  expect(Math.abs((await panelWidth()) - resized)).toBeLessThanOrEqual(1)

  await editor.page.keyboard.press('Meta+\\')
  await editor.page.keyboard.press('Meta+\\')
  await expect(panel).toBeVisible()
  expect(Math.abs((await panelWidth()) - resized)).toBeLessThanOrEqual(1)
  editor.canvas.assertNoErrors()
})
