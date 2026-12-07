import { expectDefined } from '@open-pencil/test-support/assert'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'

const editor = useEditorSetupWithClear('/?test&no-rulers')

/** The view, and the canvas point under a canvas-relative screen point. */
function view(sx = 0, sy = 0) {
  return editor.page.evaluate(
    ([x, y]) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      const { zoom, panX, panY, activeTool, selectedIds } = store.state
      return {
        zoom,
        tool: activeTool,
        selected: selectedIds.size,
        x: (x - panX) / zoom,
        y: (y - panY) / zoom
      }
    },
    [sx, sy]
  )
}

async function setup() {
  await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.graph.createNode('RECTANGLE', store.state.currentPageId, {
      x: 100,
      y: 100,
      width: 200,
      height: 100
    })
    store.clearSelection()
    store.state.zoom = 1
    store.state.panX = 0
    store.state.panY = 0
    store.requestRender()
  })
  await editor.canvas.waitForRender()
  const box = expectDefined(
    await editor.page.getByTestId('canvas-element').boundingBox(),
    'canvas bounds'
  )
  // Focus the canvas, as a user's first click on it does.
  await editor.page.mouse.click(box.x + box.width - 20, box.y + 20)
  return box
}

test('holding Z zooms in on a click about the pointer, selecting nothing, and Alt zooms out', async () => {
  const box = await setup()
  await editor.page.keyboard.down('z')
  expect((await view()).tool).toBe('ZOOM')
  await editor.page.mouse.click(box.x + 150, box.y + 120)
  expect(await view(150, 120)).toMatchObject({ zoom: 2, selected: 0, x: 150, y: 120 })
  await editor.page.keyboard.down('Alt')
  await editor.page.mouse.click(box.x + 150, box.y + 120)
  await editor.page.keyboard.up('Alt')
  expect(await view(150, 120)).toMatchObject({ zoom: 1, x: 150, y: 120 })
  await editor.page.keyboard.up('z')
  expect((await view()).tool).toBe('SELECT')
})

test('a drag with Z held fits its box to the canvas, and finishes after Z is let go', async () => {
  const box = await setup()
  await editor.page.keyboard.down('z')
  await editor.page.mouse.move(box.x + 100, box.y + 100)
  await editor.page.mouse.down()
  await editor.page.mouse.move(box.x + 200, box.y + 150, { steps: 6 })
  await editor.page.keyboard.up('z')
  await editor.page.mouse.move(box.x + 300, box.y + 200, { steps: 6 })
  await editor.page.mouse.up()
  const after = await view(box.width / 2, box.height / 2)
  expect(after.tool).toBe('SELECT')
  expect(after.zoom).toBeCloseTo(Math.min(box.width / 200, box.height / 100))
  expect(after.x).toBeCloseTo(200)
  expect(after.y).toBeCloseTo(150)
})
