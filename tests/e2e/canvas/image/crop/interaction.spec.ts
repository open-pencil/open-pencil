import { coverImageTransform } from '@open-pencil/scene-graph/images'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { cropSourceCenter, imageCropDriver } from '#tests/helpers/canvas/image-crop/driver'

const editor = useEditorSetupWithClear('/?test&no-rulers')
const crop = imageCropDriver(
  () => editor.page,
  () => editor.canvas
)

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

function sourceBasisRatio(corners: readonly Vector[]) {
  return axisLength(corners, true) / axisLength(corners, false)
}

function angle(corners: readonly Vector[], horizontal: boolean) {
  const direction = axis(corners, horizontal)
  return Math.atan2(direction.y, direction.x)
}

test('double-click converts a normal Fill to centered Crop before editing', async () => {
  const scene = await crop.show('picker', { zoom: 1, panX: 0, panY: 0 })
  await crop.hidePaints(scene.nodeId, 'strokes')
  await editor.canvas.clearHistory()

  await crop.enterByDoubleClick(scene)

  const paints = await crop.paints(scene.nodeId)
  expect(paints.fills.map((paint) => paint.imageScaleMode)).toEqual(['FILL', 'CROP'])
  expect(paints.fills[1].imageTransform).toEqual(coverImageTransform(180, 120, 96, 64))
  await expect.poll(() => crop.history()).toEqual({ canUndo: true, canRedo: false })

  await editor.page.keyboard.press('ControlOrMeta+z')
  await editor.canvas.waitForRender()
  await expect
    .poll(() => crop.paints(scene.nodeId))
    .toMatchObject({ fills: [{ imageScaleMode: 'FILL' }, { imageScaleMode: 'FILL' }] })
  await expect.poll(() => crop.edit()).toBeNull()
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
  expect(await crop.transferState()).not.toEqual(originalState)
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
  expect(paints.strokes.map((paint) => paint.imageScaleMode)).toEqual(['FILL', 'CROP'])
})

test('the paint picker targets exactly the chosen image fill', async () => {
  const scene = await crop.show('picker', { zoom: 1, panX: 0, panY: 0 })
  await crop.select(scene.nodeId)
  await crop.enterPickerPaint('fills', 1)

  const paints = await crop.paints(scene.nodeId)
  expect(paints.fills.map((paint) => paint.imageScaleMode)).toEqual(['FILL', 'CROP'])
  expect(paints.strokes.map((paint) => paint.imageScaleMode)).toEqual(['FILL', 'FILL'])
  await expect
    .poll(() => crop.edit())
    .toMatchObject({
      nodeId: scene.nodeId,
      paint: 'fills',
      index: 1
    })
  expect(paints.fills[0].imageHash).toBe(scene.imageHash)
  expect(paints.fills[1].imageHash).toBe(scene.imageHash)
})

test('the paint picker targets exactly the chosen image stroke', async () => {
  const scene = await crop.show('picker', { zoom: 1, panX: 0, panY: 0 })
  await crop.select(scene.nodeId)
  await crop.enterPickerPaint('strokes', 1)

  const paints = await crop.paints(scene.nodeId)
  expect(paints.fills.map((paint) => paint.imageScaleMode)).toEqual(['FILL', 'FILL'])
  expect(paints.strokes.map((paint) => paint.imageScaleMode)).toEqual(['FILL', 'CROP'])
  await expect
    .poll(() => crop.edit())
    .toMatchObject({
      nodeId: scene.nodeId,
      paint: 'strokes',
      index: 1
    })
})

test('a concrete picker ratio reaches a real crop corner drag', async () => {
  const scene = await crop.show('picker', { zoom: 1, panX: 0, panY: 0 })
  await crop.select(scene.nodeId)
  await crop.enterPickerPaint('fills', 1)
  await crop.selectCropAspectRatio('1:1', 1)

  const start = await crop.handle('south-east')
  await editor.canvas.drag(start.x, start.y, start.x + 70, start.y + 38)
  const corners = await crop.corners()
  if (!corners) throw new Error('Missing ratio-constrained crop corners')
  expect(sourceBasisRatio(corners)).toBeCloseTo(1, 6)
})

test('Shift preserves the original ratio with Free selected on sheared geometry', async () => {
  const scene = await crop.show('sheared', { zoom: 1, panX: 0, panY: 0 })
  await crop.enterByDoubleClick(scene)
  await crop.enterPickerPaint('fills', 0)
  await crop.selectCropAspectRatio('Free', 'free')
  const before = await crop.corners()
  if (!before) throw new Error('Missing sheared crop corners')

  const corner = await crop.handle('south-east')
  await editor.canvas.shiftDrag(corner.x, corner.y, corner.x + 56, corner.y + 30)

  const after = await crop.corners()
  if (!after) throw new Error('Missing Shift-resized crop corners')
  expect(sourceBasisRatio(after)).toBeCloseTo(sourceBasisRatio(before), 6)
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
  const corner = await crop.handle('south-east')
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
  const east = await crop.handle('east')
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
  const scene = await crop.show('workflow')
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
  await crop.removePaint(scene.nodeId, 'strokes', 1)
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

test('removing an earlier crop paint in a three-paint list ends instead of retargeting crop', async () => {
  const scene = await crop.show('workflow')
  await editor.page.evaluate((nodeId) => {
    const store = window.openPencil?.getStore?.()
    const node = store?.graph.getNode(nodeId)
    const paint = node?.fills[0]
    if (!store || !node || !paint) throw new Error('Missing three-paint fixture')
    store.graph.updateNode(nodeId, { fills: [...node.fills, structuredClone(paint)] })
  }, scene.nodeId)
  await crop.select(scene.nodeId)
  await crop.enterExistingPickerCrop('fills', 1)
  const edit = await crop.edit()
  expect(edit?.index).toBe(1)

  await crop.removePaint(scene.nodeId, 'fills', 0)

  await expect.poll(() => crop.edit()).toBeNull()
  expect(await crop.layout()).toBeNull()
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
