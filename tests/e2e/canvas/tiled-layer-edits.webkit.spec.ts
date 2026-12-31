import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { waitForSettledScene } from '#tests/helpers/canvas/page-scene'
import { tiledEditsDriver } from '#tests/helpers/canvas/tiled-edits/driver'

test.use({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 })

test.describe('edits inside a frame of a few layers', () => {
  test('redraw only the tiles around the layer, and leave nothing stale', async ({ page }) => {
    await page.goto('/?test&no-rulers')
    await new CanvasHelper(page).waitForInit()
    const scene = tiledEditsDriver(() => page)
    const { text, square } = await scene.show()

    const startEditing = await scene.tilesRenderedBy(() => scene.startEditing(text))
    const typing = await scene.tilesRenderedBy(() =>
      scene.type(' and type a line long enough to wrap')
    )
    await scene.stopEditing()
    // Into another tile, so where it went is not where it was.
    const moving = await scene.tilesRenderedBy(() => scene.moveBy(square, 760, 420))
    const recolouring = await scene.tilesRenderedBy(() => scene.recolour(square))
    const undoing = await scene.tilesRenderedBy(() => scene.undo())
    await scene.undo()

    const { tiled, redrawn } = await scene.tiledAndRedrawn()
    expect(tiled.equals(redrawn)).toBe(true)
    // Tiles are 512 px squares of the page; the frame spans four of those in view.
    expect({ startEditing, moving, recolouring, undoing }).toEqual({
      startEditing: 1,
      moving: 2,
      recolouring: 1,
      undoing: 1
    })
    expect(typing).toBeGreaterThan(0)
  })
})

test('zoomed moved layers match a fresh render through undo and redo', async ({
  page
}, testInfo) => {
  await page.goto('/?test&no-chrome&no-rulers')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const scene = tiledEditsDriver(() => page)
  const { square } = await scene.show()
  await scene.tilesRenderedBy(() => scene.moveBy(square, 760, 420))
  await canvas.setView({ panX: 320, panY: 220, zoom: 0.7 })
  await waitForSettledScene(page)

  const moved = await scene.tiledAndRedrawn()
  expect(moved.tiled.equals(moved.redrawn)).toBe(true)
  // The saved visual is Linux Chromium. Every engine still compares the tiled pixels with
  // a fresh render, including the undo and redo assertions below.
  if (process.platform === 'linux' && testInfo.project.name === 'openpencil') {
    const box = await canvas.canvas.boundingBox()
    if (!box) throw new Error('Canvas has no bounding box')
    // Crop the full frame below the workspace card, including both layer positions.
    expect(
      await page.screenshot({ clip: { x: box.x + 320, y: box.y + 220, width: 840, height: 532 } })
    ).toMatchSnapshot('moved-layer-zoom.png')
  }

  await scene.undo()
  const undone = await scene.tiledAndRedrawn()
  expect(undone.tiled.equals(undone.redrawn)).toBe(true)
  expect(undone.tiled.equals(moved.tiled)).toBe(false)
  await page.evaluate(() => window.openPencil?.getStore?.().redoAction())
  const redone = await scene.tiledAndRedrawn()
  expect(redone.tiled.equals(redone.redrawn)).toBe(true)
  expect(redone.tiled.equals(moved.tiled)).toBe(true)
  canvas.assertNoErrors()
})
