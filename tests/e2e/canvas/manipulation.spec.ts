import type { Page } from '@playwright/test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { test, expect, openPage } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import {
  getSelectedCount,
  getPageChildren,
  getSelectedNode,
  getNodeById
} from '#tests/helpers/store'

let page: Page
let canvas: CanvasHelper

test.describe.configure({ mode: 'serial' })

test.beforeAll(async ({ browser }) => {
  page = await openPage(browser)
  await page.goto('/?test')
  canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await canvas.clearCanvas()
})

test.afterAll(async () => {
  await page.close()
})

test('marquee selects two rectangles', async () => {
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 80, 80)
  await canvas.drawRect(250, 100, 80, 80)
  await canvas.pressKey('Escape')
  await canvas.waitForRender()

  await canvas.marquee(70, 70, 370, 230)

  const count = await getSelectedCount(page)
  expect(count).toBe(2)
  canvas.assertNoErrors()
})

test('marquee on empty area deselects', async () => {
  await canvas.click(140, 140)
  await canvas.waitForRender()
  expect(await getSelectedCount(page)).toBeGreaterThan(0)

  await canvas.marquee(500, 450, 620, 570)

  const count = await getSelectedCount(page)
  expect(count).toBe(0)
  canvas.assertNoErrors()
})

test('Alt+drag duplicate increases child count', async () => {
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 80, 80)
  await canvas.click(140, 140)
  await canvas.waitForRender()

  const before = (await getPageChildren(page)).length

  await canvas.altDrag(140, 140, 280, 140)

  const after = (await getPageChildren(page)).length
  expect(after).toBe(before + 1)
  canvas.assertNoErrors()
})

async function withKeyHeld(key: string, gesture: () => Promise<void>) {
  await page.keyboard.down(key)
  await gesture()
  await page.keyboard.up(key)
  await canvas.waitForRender()
}

async function selectedRect() {
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 80, 80)
  await canvas.click(140, 140)
  await canvas.waitForRender()
  return expectDefined(await getSelectedNode(page), 'selected rectangle')
}

test('Alt+Shift+drag on a selected layer duplicates it along one axis', async () => {
  const rect = await selectedRect()
  const before = (await getPageChildren(page)).length

  await withKeyHeld('Alt', () => canvas.shiftDrag(140, 140, 290, 170))

  const children = await getPageChildren(page)
  expect(children).toHaveLength(before + 1)
  expect(children.find((child) => child.id === rect.id)).toMatchObject({ x: rect.x, y: rect.y })
  const copy = expectDefined(await getSelectedNode(page), 'selected copy')
  expect(copy.id).not.toBe(rect.id)
  expect(copy).toMatchObject({ x: rect.x + 150, y: rect.y })
  canvas.assertNoErrors()
})

test('Shift+drag on a selected layer moves it along one axis and keeps it selected', async () => {
  const rect = await selectedRect()

  await canvas.shiftDrag(140, 140, 290, 170)

  expect(await getSelectedNode(page)).toMatchObject({ id: rect.id, x: rect.x + 150, y: rect.y })
  expect(await getSelectedCount(page)).toBe(1)
  canvas.assertNoErrors()
})

test('Shift+click on a selected layer deselects it on release', async () => {
  await selectedRect()
  const box = expectDefined(await canvas.canvas.boundingBox(), 'canvas bounds')

  await page.keyboard.down('Shift')
  await page.mouse.move(box.x + 140, box.y + 140)
  await page.mouse.down()
  expect(await getSelectedCount(page)).toBe(1)
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await canvas.waitForRender()

  expect(await getSelectedCount(page)).toBe(0)
  canvas.assertNoErrors()
})

test('Shift+click on another layer adds it to the selection', async () => {
  await selectedRect()
  await canvas.drawRect(300, 100, 80, 80)
  await canvas.click(140, 140)
  await canvas.waitForRender()

  await withKeyHeld('Shift', () => canvas.click(340, 140))

  expect(await getSelectedCount(page)).toBe(2)
  canvas.assertNoErrors()
})

test('duplicate shortcut Cmd+D increases child count', async () => {
  await canvas.clearCanvas()
  await canvas.drawRect(200, 200, 80, 80)
  await canvas.click(240, 240)
  await canvas.waitForRender()

  const before = (await getPageChildren(page)).length

  await canvas.pressKey('Meta+d')
  await canvas.waitForRender()

  const after = (await getPageChildren(page)).length
  expect(after).toBe(before + 1)
  canvas.assertNoErrors()
})

test('resize corner handle drag increases node dimensions', async () => {
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 100, 100)
  await canvas.click(150, 150)
  await canvas.waitForRender()

  const before = await getSelectedNode(page)
  expect(before).not.toBeNull()

  const viewport = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const id = [...store.state.selectedIds][0]
    const n = store.graph.getNode(id)
    if (!n) return null
    const abs = store.graph.getAbsolutePosition(id)
    const zoom = store.state.zoom
    const panX = store.state.panX
    const panY = store.state.panY
    return {
      handleX: (abs.x + n.width) * zoom + panX,
      handleY: (abs.y + n.height) * zoom + panY
    }
  })
  expect(viewport).not.toBeNull()

  const box = await page.getByTestId('canvas-element').boundingBox()
  if (!box) throw new Error('No canvas')

  const hx = box.x + expectDefined(viewport, 'viewport state').handleX
  const hy = box.y + expectDefined(viewport, 'viewport state').handleY

  await page.mouse.move(hx, hy)
  await page.mouse.down()
  await page.mouse.move(hx + 50, hy + 50, { steps: 10 })
  await page.mouse.up()
  await canvas.waitForRender()

  const after = await getSelectedNode(page)
  expect(expectDefined(after, 'selected node after').width).toBeGreaterThan(
    expectDefined(before, 'selected node before').width + 20
  )
  expect(expectDefined(after, 'selected node after').height).toBeGreaterThan(
    expectDefined(before, 'selected node before').height + 20
  )
  canvas.assertNoErrors()
})

test('resize snapping preferences control pixel alignment and Control bypass', async () => {
  await canvas.clearCanvas()
  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.state.snappingPreferences = { geometry: true, objects: false, pixelGrid: false }
    const id = store.createShape('RECTANGLE', 100.25, 100.25, 100, 100)
    store.select([id])
  })
  await canvas.waitForRender()
  const box = await page.getByTestId('canvas-element').boundingBox()
  if (!box) throw new Error('No canvas')

  await page.mouse.move(box.x + 200.25, box.y + 200.25)
  await page.mouse.down()
  await page.mouse.move(box.x + 206.25, box.y + 207.25, { steps: 5 })
  await page.mouse.up()
  expect(await getSelectedNode(page)).toMatchObject({ width: 106, height: 107 })

  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.state.snappingPreferences.pixelGrid = true
  })
  await page.mouse.move(box.x + 206.25, box.y + 207.25)
  await page.mouse.down()
  await page.mouse.move(box.x + 212.25, box.y + 214.25, { steps: 5 })
  await page.mouse.up()
  // Snapping rounds the size, as Figma does, and the layer keeps its fractional position.
  expect(await getSelectedNode(page)).toMatchObject({ x: 100.25, width: 112, height: 114 })

  await page.mouse.move(box.x + 212, box.y + 214)
  await page.mouse.down()
  await page.keyboard.down('Control')
  await page.mouse.move(box.x + 218, box.y + 221, { steps: 5 })
  await page.keyboard.up('Control')
  await page.mouse.up()
  expect(await getSelectedNode(page)).toMatchObject({ width: 118, height: 121 })
  canvas.assertNoErrors()
})

test('rotation handle drag rotates node', async () => {
  await canvas.clearCanvas()
  await canvas.drawRect(200, 200, 100, 100)
  await canvas.click(250, 250)
  await canvas.waitForRender()

  const before = await getSelectedNode(page)
  expect(before).not.toBeNull()
  const initialRotation = expectDefined(before, 'selected node before').rotation ?? 0

  const viewport = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const id = [...store.state.selectedIds][0]
    const n = store.graph.getNode(id)
    if (!n) return null
    const abs = store.graph.getAbsolutePosition(id)
    const zoom = store.state.zoom
    const panX = store.state.panX
    const panY = store.state.panY
    const cx = (abs.x + n.width / 2) * zoom + panX
    const topMidY = abs.y * zoom + panY
    return { cx, topMidY }
  })
  expect(viewport).not.toBeNull()

  const box = await page.getByTestId('canvas-element').boundingBox()
  if (!box) throw new Error('No canvas')

  const rx = box.x + expectDefined(viewport, 'viewport state').cx
  const ry = box.y + expectDefined(viewport, 'viewport state').topMidY - 24

  await page.mouse.move(rx, ry)
  await canvas.waitForRender()
  await page.mouse.down()
  await page.mouse.move(rx + 60, ry + 60, { steps: 15 })
  await page.mouse.up()
  await canvas.waitForRender()

  const after = await getNodeById(page, expectDefined(before, 'selected node before').id)
  expect(expectDefined(after, 'selected node after').rotation ?? 0).not.toBe(initialRotation)
  canvas.assertNoErrors()
})

test('hover highlight changes canvas rendering', async () => {
  await canvas.clearCanvas()
  await canvas.drawRect(200, 200, 100, 100)
  await canvas.pressKey('Escape')
  await canvas.waitForRender()

  const noHoverShot = await canvas.screenshotCanvas()

  await canvas.hover(250, 250)

  const hoverShot = await canvas.screenshotCanvas()

  expect(Buffer.compare(noHoverShot, hoverShot)).not.toBe(0)
  canvas.assertNoErrors()
})

async function setupFrameChild(rotation: number) {
  await canvas.clearCanvas()

  const setup = await page.evaluate((frameRotation) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const frameId = store.createShape('FRAME', 180, 160, 240, 160)
    if (!frameId) return null
    store.updateNode(frameId, { rotation: frameRotation })
    const rectId = store.createShape('RECTANGLE', 245, 205, 60, 40)
    if (!rectId) return null
    store.graph.reparentNode(rectId, frameId)
    store.updateNode(rectId, { x: 65, y: 45 })
    store.select([])
    store.requestRender()
    return { frameId, rectId }
  }, rotation)

  expect(setup).not.toBeNull()
  await canvas.waitForRender()

  const state = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const pageId = store.state.currentPageId
    const pageNode = store.graph.getNode(pageId)
    const frame = pageNode?.childIds
      .map((id: string) => store.graph.getNode(id))
      .find((node: { type: string } | undefined) => node?.type === 'FRAME')
    if (!frame) return null
    const child = frame.childIds
      .map((childId: string) => store.graph.getNode(childId))
      .find((node: { type: string } | undefined) => node?.type === 'RECTANGLE')
    if (!child) return null
    const parent = frame.parentId ? store.graph.getNode(frame.parentId) : null
    const parentAbs = parent ? store.graph.getAbsolutePosition(parent.id) : { x: 0, y: 0 }
    const frameX = parentAbs.x + frame.x
    const frameY = parentAbs.y + frame.y
    const cx = frameX + frame.width / 2
    const cy = frameY + frame.height / 2
    const childCx = frameX + child.x + child.width / 2
    const childCy = frameY + child.y + child.height / 2
    const rad = (frame.rotation * Math.PI) / 180
    const dx = childCx - cx
    const dy = childCy - cy
    return {
      childId: child.id,
      hitX: cx + dx * Math.cos(rad) - dy * Math.sin(rad),
      hitY: cy + dx * Math.sin(rad) + dy * Math.cos(rad),
      missX: frameX + 20,
      missY: frameY + 20
    }
  })

  expect(state).not.toBeNull()
  return expectDefined(state, 'frame child state')
}

test('frame children keep correct hover and click hit area without rotation', async () => {
  const state = await setupFrameChild(0)

  await canvas.hover(state.hitX, state.hitY)
  const hoveredId = await page.evaluate(() =>
    (() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      return store.state.hoveredNodeId
    })()
  )
  expect(hoveredId).toBe(state.childId)

  await canvas.click(state.hitX, state.hitY)
  await canvas.waitForRender()
  const selected = await getSelectedNode(page)
  expect(selected?.id).toBe(state.childId)

  await canvas.hover(state.missX, state.missY)
  const hoveredMiss = await page.evaluate(() =>
    (() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      return store.state.hoveredNodeId
    })()
  )
  expect(hoveredMiss).not.toBe(state.childId)
  canvas.assertNoErrors()
})

test('rotated frame children keep correct hover and click hit area', async () => {
  const state = await setupFrameChild(35)

  await canvas.hover(state.hitX, state.hitY)
  const hoveredId = await page.evaluate(() =>
    (() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      return store.state.hoveredNodeId
    })()
  )
  expect(hoveredId).toBe(state.childId)

  await canvas.click(state.hitX, state.hitY)
  await canvas.waitForRender()
  const selected = await getSelectedNode(page)
  expect(selected?.id).toBe(state.childId)

  await canvas.hover(state.missX, state.missY)
  const hoveredMiss = await page.evaluate(() =>
    (() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      return store.state.hoveredNodeId
    })()
  )
  expect(hoveredMiss).not.toBe(state.childId)
  canvas.assertNoErrors()
})

test('rotation drag exposes live rotation preview state', async () => {
  await canvas.clearCanvas()
  await canvas.drawRect(200, 200, 100, 100)
  await canvas.click(250, 250)
  await canvas.waitForRender()

  const viewport = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const id = [...store.state.selectedIds][0]
    const n = store.graph.getNode(id)
    if (!n) return null
    const abs = store.graph.getAbsolutePosition(id)
    const zoom = store.state.zoom
    const panX = store.state.panX
    const panY = store.state.panY
    const cx = (abs.x + n.width / 2) * zoom + panX
    const topMidY = abs.y * zoom + panY
    return { cx, topMidY }
  })
  expect(viewport).not.toBeNull()

  const box = await page.getByTestId('canvas-element').boundingBox()
  if (!box) throw new Error('No canvas')

  const rx = box.x + expectDefined(viewport, 'viewport state').cx
  const ry = box.y + expectDefined(viewport, 'viewport state').topMidY - 24

  await page.mouse.move(rx, ry)
  await canvas.waitForRender()
  await page.mouse.down()
  await page.mouse.move(rx + 60, ry + 60, { steps: 15 })
  await canvas.waitForRender()

  const preview = await page.evaluate(() =>
    (() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      return store.state.rotationPreview
    })()
  )
  expect(preview).not.toBeNull()

  await page.mouse.up()
  await canvas.waitForRender()

  const clearedPreview = await page.evaluate(() =>
    (() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      return store.state.rotationPreview
    })()
  )
  expect(clearedPreview).toBeNull()
  canvas.assertNoErrors()
})
