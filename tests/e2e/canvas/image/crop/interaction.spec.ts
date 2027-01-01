import type { Vector } from '@open-pencil/scene-graph/primitives'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { boardDriver } from '#tests/helpers/canvas/board-driver'
import { cropSourceCenter, imageCropDriver } from '#tests/helpers/canvas/image-crop/driver'

const editor = useEditorSetupWithClear('/?test&no-rulers')
const crop = imageCropDriver(
  () => editor.page,
  () => editor.canvas
)
const board = boardDriver(() => editor.page)

test.describe.configure({ timeout: 30_000 })
test.afterEach(() => editor.canvas.assertNoErrors())

function pointDelta(a: Vector, b: Vector): Vector {
  return { x: b.x - a.x, y: b.y - a.y }
}

function expectPoint(actual: Vector, expected: Vector) {
  expect(actual.x).toBeCloseTo(expected.x, 6)
  expect(actual.y).toBeCloseTo(expected.y, 6)
}

function axis(corners: readonly Vector[], horizontal: boolean) {
  return horizontal ? pointDelta(corners[0], corners[1]) : pointDelta(corners[0], corners[3])
}

function axisLength(corners: readonly Vector[], horizontal: boolean) {
  const direction = axis(corners, horizontal)
  return Math.hypot(direction.x, direction.y)
}

function angle(corners: readonly Vector[], horizontal: boolean) {
  const direction = axis(corners, horizontal)
  return Math.atan2(direction.y, direction.x)
}

test('a double-clicked Fill image stays Fill until the crop first changes it', async () => {
  const scene = await crop.show('picker', { zoom: 1, panX: 0, panY: 0 })
  await crop.dropPaints(scene.nodeId, 'strokes')
  await editor.canvas.clearHistory()
  const modes = async () =>
    (await crop.paints(scene.nodeId)).fills.map((paint) => paint.imageScaleMode)

  await crop.enterByDoubleClick(scene)
  expect(await modes()).toEqual(['FILL', 'FILL'])
  await expect.poll(() => crop.history()).toEqual({ canUndo: false, canRedo: false })

  const start = await crop.viewportCenter()
  await editor.canvas.drag(start.x, start.y, start.x + 20, start.y + 10)
  await expect.poll(modes).toEqual(['FILL', 'CROP'])

  await editor.page.keyboard.press('ControlOrMeta+z')
  await expect.poll(modes).toEqual(['FILL', 'FILL'])
  await expect.poll(() => crop.history()).toEqual({ canUndo: false, canRedo: true })
})

test('a handle of the layer crops it over a picture that stays put, in one undo step', async () => {
  const scene = await crop.show('workflow', { zoom: 1, panX: 110, panY: 80 })
  await crop.enterByDoubleClick(scene)
  await editor.canvas.clearHistory()
  const box = await crop.box(scene.nodeId)
  const picture = (await crop.layout())?.image
  if (!picture) throw new Error('Missing crop layout')

  const west = await crop.handle('viewport', 'west')
  const center = await crop.viewportCenter()
  await editor.canvas.drag(
    west.x,
    west.y,
    west.x + (center.x - west.x) / 3,
    west.y + (center.y - west.y) / 3
  )

  await expect.poll(async () => (await crop.box(scene.nodeId)).width).toBeLessThan(box.width - 20)
  const after = (await crop.layout())?.image
  if (!after) throw new Error('Missing crop layout after the drag')
  for (const [index, corner] of picture.entries()) expectPoint(after[index], corner)

  await editor.page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => crop.box(scene.nodeId)).toEqual(box)
  await expect.poll(() => crop.history()).toEqual({ canUndo: false, canRedo: true })
})

test('the dimmed part of the picture moves it', async () => {
  const scene = await crop.show('workflow', { zoom: 1, panX: 110, panY: 80 })
  await crop.enterByDoubleClick(scene)
  const original = await crop.paints(scene.nodeId)
  const frame = await crop.handle('viewport', 'south-east')
  const corner = await crop.handle('image', 'south-east')
  const dimmed = { x: (frame.x + corner.x) / 2, y: (frame.y + corner.y) / 2 }

  await editor.canvas.drag(dimmed.x, dimmed.y, dimmed.x + 18, dimmed.y + 12)

  await expect.poll(() => crop.paints(scene.nodeId)).not.toEqual(original)
  await expect.poll(() => crop.edit()).toMatchObject({ nodeId: scene.nodeId })
})

test('a press on the dimmed picture over a checklist box moves the picture', async () => {
  const scene = await crop.show('workflow', { zoom: 1, panX: 110, panY: 80 })
  await crop.enterByDoubleClick(scene)
  const layout = await crop.layout()
  if (!layout) throw new Error('Missing crop layout')
  // Between the picture's and the layer's left edges, where the picture shows dimmed.
  const west = await crop.handle('viewport', 'west')
  const from = {
    x: (west.x + (layout.image[0].x + layout.image[3].x) / 2) / 2,
    y: west.y
  }
  // A hung box sits half an indent before its words, on their first line.
  const text = await board.addChecklist(from.x - 110 + 12, from.y - 80 - 10, true)
  await editor.canvas.waitForRender()

  await editor.canvas.drag(from.x, from.y, from.x + 20, from.y)

  await expect
    .poll(async () => (await crop.layout())?.image[0].x)
    .toBeCloseTo(layout.image[0].x + 20, 4)
  expect(await board.ticks(text)).toEqual([false, false])

  await editor.page.keyboard.press('Escape')
  await editor.canvas.click(from.x, from.y)
  await expect.poll(() => board.ticks(text)).toEqual([true, false])
})

test('another button pressed during a crop drag leaves it held', async () => {
  const scene = await crop.show('workflow', { zoom: 1, panX: 110, panY: 80 })
  await crop.enterByDoubleClick(scene)
  await editor.canvas.clearHistory()
  const original = await crop.paints(scene.nodeId)
  const from = await crop.viewportCenter()
  const bounds = await editor.page.getByTestId('canvas-element').boundingBox()
  if (!bounds) throw new Error('Missing canvas')
  const { x, y } = bounds
  const { mouse } = editor.page
  await mouse.move(x + from.x, y + from.y)
  await mouse.down()
  await mouse.move(x + from.x + 10, y + from.y)
  await mouse.down({ button: 'middle' })
  await mouse.up({ button: 'middle' })
  const held = await crop.paints(scene.nodeId)
  await mouse.move(x + from.x + 20, y + from.y)
  await expect.poll(() => crop.paints(scene.nodeId)).not.toEqual(held)
  await mouse.up()

  await expect.poll(() => crop.paints(scene.nodeId)).not.toEqual(original)
  await expect.poll(() => crop.history()).toEqual({ canUndo: true, canRedo: false })
  await editor.page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => crop.paints(scene.nodeId)).toEqual(original)
})

test('double-click enters crop mode and a move is one undo step', async () => {
  const scene = await crop.show('workflow')
  await crop.enterByDoubleClick(scene)
  await expect
    .poll(() => crop.edit())
    .toMatchObject({
      nodeId: scene.nodeId,
      paint: 'strokes',
      index: 1
    })
  const original = await crop.paints(scene.nodeId)
  const originalState = await crop.transferState()
  const beforeCorners = await crop.corners()
  if (!beforeCorners) throw new Error('Missing crop corners')
  await editor.canvas.clearHistory()

  const start = await crop.viewportCenter()
  const end = { x: start.x + 36, y: start.y + 18 }
  const box = await editor.canvas.canvas.boundingBox()
  if (!box) throw new Error('Missing canvas bounds')
  await editor.page.mouse.move(box.x + start.x, box.y + start.y)
  await editor.page.mouse.down()
  await editor.page.mouse.move(box.x + end.x, box.y + end.y, { steps: 5 })
  await expect.poll(() => crop.paints(scene.nodeId)).not.toEqual(original)
  await editor.page.mouse.up()
  const afterCorners = await crop.corners()
  if (!afterCorners) throw new Error('Missing moved crop corners')
  expect(afterCorners).not.toEqual(beforeCorners)
  await expect.poll(() => crop.history()).toEqual({ canUndo: true, canRedo: false })

  await editor.page.keyboard.press('ControlOrMeta+z')
  await editor.canvas.waitForRender()
  await expect.poll(() => crop.paints(scene.nodeId)).toEqual(original)
  expect(await crop.transferState()).toEqual(originalState)
  await expect.poll(() => crop.history()).toEqual({ canUndo: false, canRedo: true })
})

test('double-click crops the topmost image stroke when an image fill is also present', async () => {
  const scene = await crop.show('picker', { zoom: 1, panX: 0, panY: 0 })

  await crop.enterByDoubleClick(scene)

  await expect
    .poll(() => crop.edit())
    .toMatchObject({
      nodeId: scene.nodeId,
      paint: 'strokes',
      index: 1
    })
  const paints = await crop.paints(scene.nodeId)
  expect(paints.fills.map((paint) => paint.imageScaleMode)).toEqual(['FILL', 'FILL'])
  expect(paints.strokes.map((paint) => paint.imageScaleMode)).toEqual(['FILL', 'FILL'])
})

test('a picker ratio crops the layer to it, and its handles keep it', async () => {
  const scene = await crop.show('picker', { zoom: 1, panX: 0, panY: 0 })
  await crop.select(scene.nodeId)
  await crop.enterPickerPaint('fills', 1)
  const picture = (await crop.layout())?.image
  if (!picture) throw new Error('Missing crop layout')
  await crop.selectCropAspectRatio('1:1', 1)

  const square = await crop.box(scene.nodeId)
  expect(square.width).toBeCloseTo(square.height, 6)
  const after = (await crop.layout())?.image
  if (!after) throw new Error('Missing crop layout after the ratio')
  for (const [index, corner] of picture.entries()) expectPoint(after[index], corner)

  const start = await crop.handle('viewport', 'south-east')
  const center = await crop.viewportCenter()
  await editor.canvas.drag(start.x, start.y, (start.x + center.x) / 2, (start.y + center.y) / 2)
  await expect
    .poll(async () => (await crop.box(scene.nodeId)).width)
    .toBeLessThan(square.width - 10)
  const smaller = await crop.box(scene.nodeId)
  // A kept ratio still lands one side on a whole pixel.
  expect(Math.abs(smaller.width - smaller.height)).toBeLessThanOrEqual(0.5)
})

test('the canvas dispatcher forwards crop modifiers at 200% on reflected geometry', async () => {
  const scene = await crop.show('workflow')
  await crop.enterByDoubleClick(scene)
  const zoom = await editor.page.evaluate(() => window.openPencil?.getStore?.().state.zoom)
  expect(zoom).toBe(2)
  await editor.canvas.clearHistory()

  const beforeAlt = await crop.corners()
  if (!beforeAlt) throw new Error('Missing original crop corners')
  const beforeCenter = cropSourceCenter(beforeAlt)
  const corner = await crop.handle('image', 'south-east')
  await editor.canvas.altDrag(corner.x, corner.y, corner.x + 34, corner.y + 24)
  const afterAlt = await crop.corners()
  if (!afterAlt) throw new Error('Missing Alt crop corners')
  expectPoint(cropSourceCenter(afterAlt), beforeCenter)
  expect(afterAlt).not.toEqual(beforeAlt)
  expect(axisLength(afterAlt, true)).not.toBeCloseTo(axisLength(beforeAlt, true), 6)
  expect(axisLength(afterAlt, false)).not.toBeCloseTo(axisLength(beforeAlt, false), 6)
  await editor.page.keyboard.press('ControlOrMeta+z')
  await editor.canvas.waitForRender()
  await editor.page.keyboard.press('Escape')
  await crop.enterByDoubleClick(scene)

  const beforeControl = await crop.corners()
  if (!beforeControl) throw new Error('Missing restored crop corners')
  const east = await crop.handle('image', 'east')
  await editor.canvas.dragWith('Control', east.x, east.y, east.x + 28, east.y + 12)
  const afterControl = await crop.corners()
  if (!afterControl) throw new Error('Missing Control crop corners')
  expectPoint(axis(afterControl, false), axis(beforeControl, false))
  expect(axis(afterControl, true)).not.toEqual(axis(beforeControl, true))
  await editor.page.keyboard.press('ControlOrMeta+z')
  await editor.canvas.waitForRender()
  await editor.page.keyboard.press('Escape')
  await crop.enterByDoubleClick(scene)

  const beforeShift = await crop.corners()
  if (!beforeShift) throw new Error('Missing restored crop corners before rotation')
  const screen = await crop.layout()
  if (!screen) throw new Error('Missing crop layout')
  const start = screen.rotation
  const screenCenter = {
    x: (screen.image[0].x + screen.image[2].x) / 2,
    y: (screen.image[0].y + screen.image[2].y) / 2
  }
  const radians = (18 * Math.PI) / 180
  const dx = start.x - screenCenter.x
  const dy = start.y - screenCenter.y
  const end = {
    x: screenCenter.x + dx * Math.cos(radians) - dy * Math.sin(radians),
    y: screenCenter.y + dx * Math.sin(radians) + dy * Math.cos(radians)
  }
  await editor.canvas.shiftDrag(start.x, start.y, end.x, end.y)
  const afterShift = await crop.corners()
  if (!afterShift) throw new Error('Missing Shift crop corners')
  const degrees = ((angle(afterShift, true) - angle(beforeShift, true)) * 180) / Math.PI
  expect(Math.abs(degrees)).toBeCloseTo(15, 6)
})

test('Escape cancels only a crop drag, Enter applies, and outside press is consumed', async () => {
  const scene = await crop.show('workflow', { zoom: 1, panX: 110, panY: 80 })
  await crop.enterByDoubleClick(scene)
  const original = await crop.paints(scene.nodeId)
  const originalState = await crop.transferState()
  await editor.canvas.clearHistory()

  const start = await crop.viewportCenter()
  const box = await editor.canvas.canvas.boundingBox()
  if (!box) throw new Error('Missing canvas bounds')
  await editor.page.mouse.move(box.x + start.x, box.y + start.y)
  await editor.page.mouse.down()
  await editor.page.mouse.move(box.x + start.x + 32, box.y + start.y + 12, { steps: 5 })
  await expect.poll(() => crop.paints(scene.nodeId)).not.toEqual(original)
  expect(await crop.transferState()).not.toEqual(originalState)
  await editor.page.keyboard.press('Escape')
  await editor.page.mouse.up()
  await expect.poll(() => crop.paints(scene.nodeId)).toEqual(original)
  expect(await crop.transferState()).toEqual(originalState)
  await expect.poll(() => crop.edit()).toMatchObject({ nodeId: scene.nodeId })
  await expect.poll(() => crop.history()).toEqual({ canUndo: false, canRedo: false })

  await editor.canvas.drag(start.x, start.y, start.x + 26, start.y + 14)
  const applied = await crop.paints(scene.nodeId)
  expect(applied).not.toEqual(original)
  await editor.page.keyboard.press('Enter')
  await expect.poll(() => crop.edit()).toBeNull()
  await expect.poll(() => crop.paints(scene.nodeId)).toEqual(applied)

  await crop.enterByDoubleClick(scene)
  await crop.outsideClick(scene)
  await expect.poll(() => crop.edit()).toBeNull()
  await expect.poll(() => crop.selectedIds()).toEqual([scene.nodeId])
})

test('selection, page, paint deletion, node deletion, and read-only clear crop mode', async () => {
  const scene = await crop.show('workflow')
  await crop.enterByDoubleClick(scene)
  await crop.select(scene.outsideId)
  await expect.poll(() => crop.edit()).toBeNull()

  await crop.enterByDoubleClick(scene)
  if (!scene.secondPageId) throw new Error('Missing cleanup page')
  await crop.switchPage(scene.secondPageId)
  await expect.poll(() => crop.edit()).toBeNull()
  await crop.switchPage(
    await editor.page.evaluate(() => window.openPencil?.getStore?.().graph.getPages()[0].id ?? '')
  )

  await crop.enterByDoubleClick(scene)
  await crop.dropPaints(scene.nodeId, 'strokes', 1)
  await expect.poll(() => crop.edit()).toBeNull()

  await editor.page.evaluate((id) => window.openPencil?.getStore?.().select([id]), scene.nodeId)
  await crop.enterByDoubleClick(scene)
  await editor.canvas.deleteSelection()
  await expect.poll(() => crop.edit()).toBeNull()
  expect(
    await editor.page.evaluate(
      (id) => window.openPencil?.getStore?.().graph.getNode(id) ?? null,
      scene.nodeId
    )
  ).toBeNull()

  await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.undo.undo()
  })
  await editor.canvas.waitForRender()
  await crop.enterByDoubleClick(scene)
  const readOnlyBefore = await crop.paints(scene.nodeId)
  const readOnlyState = await crop.transferState()
  const readOnlyStart = await crop.viewportCenter()
  const readOnlyBox = await editor.canvas.canvas.boundingBox()
  if (!readOnlyBox) throw new Error('Missing canvas bounds')
  await editor.page.mouse.move(readOnlyBox.x + readOnlyStart.x, readOnlyBox.y + readOnlyStart.y)
  await editor.page.mouse.down()
  await editor.page.mouse.move(
    readOnlyBox.x + readOnlyStart.x + 24,
    readOnlyBox.y + readOnlyStart.y + 12,
    { steps: 4 }
  )
  await expect.poll(() => crop.paints(scene.nodeId)).not.toEqual(readOnlyBefore)
  await crop.setReadOnly(true)
  await editor.page.mouse.up()
  await expect.poll(() => crop.edit()).toBeNull()
  await expect.poll(() => crop.paints(scene.nodeId)).toEqual(readOnlyBefore)
  expect(await crop.transferState()).toEqual(readOnlyState)
  await crop.setReadOnly(false)
})

test('a no-op crop session preserves image bytes, graph data, and history', async () => {
  const scene = await crop.show('workflow')
  await crop.select(scene.nodeId)
  await editor.canvas.clearHistory()
  const stateBefore = await crop.transferState()
  expect(stateBefore.images.some(([hash]) => hash === scene.imageHash)).toBe(true)

  await crop.enterByDoubleClick(scene)
  await editor.page.keyboard.press('Enter')
  await expect.poll(() => crop.edit()).toBeNull()

  expect(await crop.transferState()).toEqual(stateBefore)
  await expect.poll(() => crop.history()).toEqual({ canUndo: false, canRedo: false })
})
