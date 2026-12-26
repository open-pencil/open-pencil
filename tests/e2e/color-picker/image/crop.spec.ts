import type { Page } from '@playwright/test'

import { imageFillMatrix } from '@open-pencil/scene-graph/images'

import { expect, test, openPage } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

let page: Page
let canvas: CanvasHelper

test.describe.configure({ mode: 'serial' })
test.describe.configure({ timeout: 60_000 })

test.beforeAll(async ({ browser }) => {
  page = await openPage(browser)
  await page.goto('/?test')
  canvas = new CanvasHelper(page)
  await canvas.waitForInit()
})

test.afterAll(async () => {
  await page.close()
})

async function openImagePicker(index: number) {
  const swatch = page.getByTestId('fill-picker-swatch').nth(index)
  await swatch.click()
  await expect(page.getByTestId('fill-picker-tab-image')).toBeVisible()
}

async function installImagePaints(
  fills: number,
  strokes: number,
  active?: { paint: 'fills' | 'strokes'; index: number }
) {
  await page.evaluate(
    async ({ fills, strokes, active }) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      const nodeId = [...store.state.selectedIds][0]
      const node = nodeId ? store.graph.getNode(nodeId) : null
      if (!node) throw new Error('Missing selected layer')

      const image = document.createElement('canvas')
      image.width = 80
      image.height = 40
      const context = image.getContext('2d')
      if (!context) throw new Error('Cannot create crop test image')
      context.fillStyle = '#ef4444'
      context.fillRect(0, 0, 40, 40)
      context.fillStyle = '#3b82f6'
      context.fillRect(40, 0, 40, 40)
      const blob = await new Promise<Blob>((resolve, reject) => {
        image.toBlob((result) => {
          if (result) resolve(result)
          else reject(new Error('Cannot encode crop test image'))
        })
      })
      const imageHash = store.storeImage(new Uint8Array(await blob.arrayBuffer()))
      const paint = (index: number, paintList: 'fills' | 'strokes') => {
        const isActive = active?.paint === paintList && active.index === index
        return {
          type: 'IMAGE' as const,
          imageHash,
          imageScaleMode: isActive ? ('CROP' as const) : ('FILL' as const),
          imageTransform: isActive
            ? {
                m00: node.width / (Math.max(node.width / 80, node.height / 40) * 80),
                m01: 0,
                m02: 0.16666666666666663,
                m10: 0,
                m11: node.height / (Math.max(node.width / 80, node.height / 40) * 40),
                m12: 0
              }
            : undefined,
          color: { r: 0, g: 0, b: 0, a: 1 },
          visible: true,
          opacity: 1
        }
      }
      const stroke = (index: number) => ({
        ...paint(index, 'strokes'),
        weight: 1,
        align: 'CENTER' as const
      })
      store.graph.updateNode(node.id, {
        fills: Array.from({ length: fills }, (_, index) => paint(index, 'fills')),
        strokes: Array.from({ length: strokes }, (_, index) => stroke(index))
      })
      if (active)
        store.state.imageCropEdit = { ...active, nodeId: node.id, imageHash, aspectRatio: 'free' }
      else store.state.imageCropEdit = null
      store.requestRender()
    },
    { fills, strokes, active }
  )
  await canvas.waitForRender()
}

test('crop mode targets one exact image fill and survives closing its picker', async () => {
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await installImagePaints(2, 0)
  await openImagePicker(1)

  await page.getByTestId('fill-picker-image-scale-mode').click()
  await page.getByRole('option', { name: 'Crop', exact: true }).click()

  await expect
    .poll(() =>
      page.evaluate(() => {
        const store = window.openPencil?.getStore?.()
        const nodeId = store && [...store.state.selectedIds][0]
        const node = nodeId ? store.graph.getNode(nodeId) : null
        return {
          edit: store?.state.imageCropEdit,
          first: node?.fills[0]?.imageScaleMode,
          second: node?.fills[1]?.imageScaleMode
        }
      })
    )
    .toMatchObject({
      edit: { paint: 'fills', index: 1, aspectRatio: 'free' },
      first: 'FILL',
      second: 'CROP'
    })

  await page.keyboard.press('Escape')
  await expect(page.locator('[data-picker-content]')).toHaveCount(0)
  await expect
    .poll(() => page.evaluate(() => window.openPencil?.getStore?.().state.imageCropEdit))
    .toMatchObject({ paint: 'fills', index: 1 })

  await openImagePicker(1)
  await page.getByTestId('fill-picker-crop-aspect-ratio').click()
  await page.getByRole('option', { name: '1:1', exact: true }).click()
  await page.getByTestId('fill-picker-crop-image').click()
  await expect(page.getByTestId('fill-picker-crop-controls')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => window.openPencil?.getStore?.().state.imageCropEdit))
    .toMatchObject({ paint: 'fills', index: 1, aspectRatio: 1 })
})

test('crop mode targets the selected stroke image paint', async () => {
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await installImagePaints(0, 2)
  await openImagePicker(1)

  await page.getByTestId('fill-picker-image-scale-mode').click()
  await page.getByRole('option', { name: 'Crop', exact: true }).click()

  await expect
    .poll(() =>
      page.evaluate(() => {
        const store = window.openPencil?.getStore?.()
        const nodeId = store && [...store.state.selectedIds][0]
        const node = nodeId ? store.graph.getNode(nodeId) : null
        return {
          edit: store?.state.imageCropEdit,
          first: node?.strokes[0]?.imageScaleMode,
          second: node?.strokes[1]?.imageScaleMode
        }
      })
    )
    .toMatchObject({
      edit: { paint: 'strokes', index: 1 },
      first: 'FILL',
      second: 'CROP'
    })
})

test('crop handle presses keep open only the exact crop target picker', async () => {
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await installImagePaints(2, 0, { paint: 'fills', index: 1 })

  await openImagePicker(0)
  await canvas.click(100, 100)
  await expect(page.locator('[data-picker-content]')).toHaveCount(0)
  await expect
    .poll(() => page.evaluate(() => window.openPencil?.getStore?.().state.imageCropEdit))
    .toMatchObject({ paint: 'fills', index: 1 })

  await openImagePicker(1)
  await canvas.click(100, 100)
  await expect(page.locator('[data-picker-content]')).toBeVisible()
})

test('crop controls batch zoom and fit as picker edits', async () => {
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await installImagePaints(1, 0, { paint: 'fills', index: 0 })
  const variableId = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    const id = store && [...store.state.selectedIds][0]
    if (!store || !id) throw new Error('Missing crop layer')
    const collection = store.graph.createCollection('Crop binding')
    const variable = store.graph.createVariable('Crop color', 'COLOR', collection.id, {
      r: 0.1,
      g: 0.2,
      b: 0.3,
      a: 1
    })
    store.graph.bindVariable(id, 'fills/0/color', variable.id)
    store.requestRender()
    return variable.id
  })
  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.state.imageCropEdit = null
  })
  await openImagePicker(0)
  await page.getByTestId('fill-picker-crop-image').click()
  const controls = page.getByTestId('fill-picker-crop-controls')
  await expect(controls).toBeVisible()
  const transform = () =>
    page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      const id = store && [...store.state.selectedIds][0]
      return id ? store.graph.getNode(id)?.fills[0]?.imageTransform : null
    })
  const original = await transform()
  expect(original).not.toBeNull()

  await canvas.clearHistory()
  await canvas.dragNumberField(page.getByTestId('fill-picker-crop-zoom'), 30)
  await expect.poll(transform).not.toEqual(original)
  expect(
    await page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      const id = store && [...store.state.selectedIds][0]
      return id ? store.graph.getNode(id)?.boundVariables['fills/0/color'] : null
    })
  ).toBe(variableId)
  await expect(controls).toBeVisible()
  await expect(page.getByRole('spinbutton', { name: 'Crop zoom', exact: true })).toHaveAttribute(
    'aria-valuenow',
    '130'
  )
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(transform).toEqual(original)

  await page.getByTestId('fill-picker-crop-image').click()
  await expect(controls).toBeVisible()
  await canvas.clearHistory()
  const zoomInput = page.getByRole('spinbutton', { name: 'Crop zoom', exact: true })
  await zoomInput.click()
  await zoomInput.press('ControlOrMeta+a')
  await zoomInput.pressSequentially('140')
  await zoomInput.press('Enter')
  await expect.poll(transform).not.toEqual(original)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(transform).toEqual(original)

  await page.getByTestId('fill-picker-crop-image').click()
  await expect(controls).toBeVisible()
  await canvas.clearHistory()
  const layer = () =>
    page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      const id = store && [...store.state.selectedIds][0]
      const node = id ? store.graph.getNode(id) : null
      return node && { width: node.width, height: node.height }
    })
  const cropped = await layer()
  await page.getByTestId('fill-picker-crop-fit').click()
  // The 80 × 40 image covering a 160 × 120 layer is 240 × 120 in full.
  await expect.poll(layer).toEqual({ width: 240, height: 120 })
  await expect(controls).toBeVisible()
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(layer).toEqual(cropped)
  await expect.poll(transform).toEqual(original)
})

test('a rotated image keeps its rendered Fill placement when converted by the picker', async () => {
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await installImagePaints(1, 0)
  const original = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    const id = store && [...store.state.selectedIds][0]
    const node = id ? store.graph.getNode(id) : null
    const paint = node?.fills[0]
    if (!store || !node || paint?.type !== 'IMAGE') throw new Error('Missing image fill')
    const rotated = { ...paint, imageRotation: 90 }
    store.graph.updateNode(node.id, { fills: [rotated] })
    return { nodeId: node.id, paint: rotated, width: node.width, height: node.height }
  })
  const originalMatrix = imageFillMatrix(original.paint, original, 80, 40)
  await openImagePicker(0)

  await page.getByTestId('fill-picker-image-scale-mode').click()
  await page.getByRole('option', { name: 'Crop', exact: true }).click()

  await expect
    .poll(() =>
      page.evaluate(() => {
        const store = window.openPencil?.getStore?.()
        const nodeId = store && [...store.state.selectedIds][0]
        const node = nodeId ? store.graph.getNode(nodeId) : null
        return {
          nodeId,
          imageScaleMode: node?.fills[0]?.imageScaleMode,
          edit: store?.state.imageCropEdit
        }
      })
    )
    .toMatchObject({
      nodeId: original.nodeId,
      imageScaleMode: 'CROP',
      edit: {
        nodeId: original.nodeId,
        paint: 'fills',
        index: 0,
        aspectRatio: 'free'
      }
    })
  await expect(page.getByTestId('fill-picker-crop-controls')).toBeVisible()

  const converted = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    const id = store && [...store.state.selectedIds][0]
    const node = id ? store.graph.getNode(id) : null
    const paint = node?.fills[0]
    if (!node || paint?.type !== 'IMAGE') throw new Error('Missing converted image fill')
    return { paint, width: node.width, height: node.height }
  })
  const convertedMatrix = imageFillMatrix(converted.paint, converted, 80, 40)
  for (let index = 0; index < originalMatrix.length; index++)
    expect(convertedMatrix[index]).toBeCloseTo(originalMatrix[index], 8)
  expect(converted.paint.imageRotation).toBe(90)
})

test('a stroke crop keeps its picker controls after updates but not on another image', async () => {
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await installImagePaints(0, 1, { paint: 'strokes', index: 0 })
  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.state.imageCropEdit = null
  })
  await openImagePicker(0)
  await page.getByTestId('fill-picker-crop-image').click()
  const controls = page.getByTestId('fill-picker-crop-controls')
  await expect(controls).toBeVisible()

  await page.getByTestId('fill-picker-crop-rotate').click()

  await expect
    .poll(() => page.evaluate(() => window.openPencil?.getStore?.().state.imageCropEdit))
    .toMatchObject({ paint: 'strokes', index: 0 })
  await expect(controls).toBeVisible()

  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    const id = store && [...store.state.selectedIds][0]
    const node = id ? store.graph.getNode(id) : null
    const paint = node?.strokes[0]
    if (!store || !node || !paint) throw new Error('Missing crop stroke')
    store.graph.updateNode(node.id, { strokes: [{ ...paint, opacity: 0.6 }] })
  })
  await canvas.waitForRender()
  await expect(controls).toBeVisible()

  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    const id = store && [...store.state.selectedIds][0]
    const node = id ? store.graph.getNode(id) : null
    const paint = node?.strokes[0]
    if (!store || !node || !paint) throw new Error('Missing crop stroke')
    store.graph.updateNode(node.id, { strokes: [{ ...paint, imageHash: 'another' }] })
  })

  await expect
    .poll(() => page.evaluate(() => window.openPencil?.getStore?.().state.imageCropEdit))
    .toBeNull()
  await expect(controls).toHaveCount(0)
})

test('crop rotation is one picker edit', async () => {
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await installImagePaints(1, 0, { paint: 'fills', index: 0 })
  await openImagePicker(0)
  const transform = () =>
    page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      const id = store && [...store.state.selectedIds][0]
      return id ? store.graph.getNode(id)?.fills[0]?.imageTransform : null
    })
  const original = await transform()

  await canvas.clearHistory()
  await page.getByTestId('fill-picker-crop-rotate').click()
  await expect.poll(transform).not.toEqual(original)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(transform).toEqual(original)
})

test('a colour binding that cannot be read stays through leaving a crop and turning the picture', async () => {
  await page.keyboard.press('Escape')
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 160, 120)
  await installImagePaints(1, 0)
  const variableId = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    const id = store && [...store.state.selectedIds][0]
    if (!store || !id) throw new Error('Missing crop layer')
    const collection = store.graph.createCollection('Broken binding')
    const variable = store.graph.createVariable('Broken color', 'COLOR', collection.id, {
      aliasId: 'missing'
    })
    store.graph.bindVariable(id, 'fills/0/color', variable.id)
    store.requestRender()
    return variable.id
  })
  const layer = () =>
    page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      const node = store?.graph.getNode([...store.state.selectedIds][0])
      return {
        mode: node?.fills[0].imageScaleMode,
        bound: node?.boundVariables['fills/0/color'],
        turned: Math.abs(node?.fills[0].imageTransform?.m01 ?? 0) > 0.1,
        cropping: !!store?.state.imageCropEdit
      }
    })
  const untouched = { mode: 'FILL', bound: variableId, turned: false }

  await canvas.dblclick(180, 160)
  await expect.poll(layer).toEqual({ ...untouched, cropping: true })
  await openImagePicker(0)
  await page.getByTestId('fill-picker-image-scale-mode').click()
  await page.getByRole('option', { name: 'Fill', exact: true }).click()
  await expect.poll(layer).toEqual({ ...untouched, cropping: false })

  await page.keyboard.press('Escape')
  await canvas.dblclick(180, 160)
  await expect.poll(layer).toEqual({ ...untouched, cropping: true })
  await openImagePicker(0)
  await page.getByTestId('fill-picker-crop-rotate').click()
  await expect
    .poll(layer)
    .toEqual({ mode: 'CROP', bound: variableId, turned: true, cropping: true })

  const zoom = page.getByTestId('fill-picker-crop-zoom')
  const transform = () =>
    page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      return store?.graph.getNode([...store.state.selectedIds][0])?.fills[0].imageTransform
    })
  const turned = await transform()
  await canvas.clearHistory()
  await canvas.dragNumberField(zoom, 30)
  await expect.poll(transform).not.toEqual(turned)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(transform).toEqual(turned)

  if (!(await zoom.isVisible())) await openImagePicker(0)
  const box = await zoom.boundingBox()
  if (!box) throw new Error('Missing crop zoom')
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x + 30, at.y, { steps: 10 })
  await expect.poll(transform).not.toEqual(turned)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect.poll(transform).toEqual(turned)
})
