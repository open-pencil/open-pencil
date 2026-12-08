import { expectDefined } from '@open-pencil/test-support/assert'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { CanvasGuideDriver } from '#tests/helpers/canvas/guides'
import { pageScene, showView } from '#tests/helpers/canvas/page-scene'
import type * as ZoomToolScenes from '#tests/helpers/canvas/zoom-tool/scene'

const editor = useEditorSetupWithClear('/?test')
const scenes = pageScene<typeof ZoomToolScenes>(
  () => editor.page,
  '/tests/helpers/canvas/zoom-tool/scene.ts'
)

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
  await scenes.build('createZoomToolScene')
  await showView(editor.page, { zoom: 1, panX: 0, panY: 0 })
  await editor.canvas.waitForRender()
  const box = expectDefined(
    await editor.page.getByTestId('canvas-element').boundingBox(),
    'canvas bounds'
  )
  // Focus the canvas, as a user's first click on it does.
  await editor.page.mouse.click(box.x + box.width - 40, box.y + 40)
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

test('Alt pressed with the pointer still turns a drag outward, and Z let go under Alt ends the hold', async () => {
  const box = await setup()
  await editor.page.keyboard.down('z')
  await editor.page.mouse.move(box.x + 100, box.y + 100)
  await editor.page.mouse.down()
  await editor.page.mouse.move(box.x + 300, box.y + 200, { steps: 6 })
  await editor.page.keyboard.down('Alt')
  await editor.page.mouse.up()
  expect((await view()).zoom).toBe(0.5)
  await editor.page.keyboard.up('z')
  await editor.page.keyboard.up('Alt')
  expect((await view()).tool).toBe('SELECT')
})

test('a click with Z held on a guide zooms, leaving the guide unselected where it was', async () => {
  const box = await setup()
  await new CanvasGuideDriver(editor.page).addFromRuler('x', 400, 300)
  const guides = () =>
    editor.page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      return {
        selected: store.state.guides.selected,
        guides: store.graph.getNode(store.state.currentPageId)?.guides
      }
    })
  const before = await guides()
  await editor.page.keyboard.down('z')
  await editor.page.mouse.click(box.x + 400, box.y + 300)
  await editor.page.keyboard.up('z')
  expect((await view()).zoom).toBe(2)
  expect(await guides()).toEqual({ ...before, selected: null })
})
