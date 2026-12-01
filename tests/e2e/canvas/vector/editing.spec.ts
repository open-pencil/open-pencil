import { fromUint8Array } from 'js-base64'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { vectorEditDriver } from '#tests/helpers/canvas/vector-edit/driver'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')

test('vector edit overlay follows nested transforms and live path fills', async () => {
  await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const pageId = store.state.currentPageId
    const rectBlob = (x: number, y: number, width: number, height: number) => {
      const blob = new Uint8Array(38)
      const view = new DataView(blob.buffer)
      const points = [
        { command: 1, x, y },
        { command: 2, x: x + width, y },
        { command: 2, x: x + width, y: y + height },
        { command: 2, x, y: y + height }
      ]
      let offset = 0
      for (const point of points) {
        blob[offset] = point.command
        view.setFloat32(offset + 1, point.x, true)
        view.setFloat32(offset + 5, point.y, true)
        offset += 9
      }
      blob[offset] = 0
      return blob
    }

    const blue = {
      type: 'SOLID' as const,
      color: { r: 0.23, g: 0.51, b: 0.96, a: 1 },
      visible: true,
      opacity: 1
    }
    const orange = {
      type: 'SOLID' as const,
      color: { r: 1, g: 0.4, b: 0, a: 1 },
      visible: true,
      opacity: 1
    }
    const frame = store.graph.createNode('FRAME', pageId, {
      name: 'Edit host',
      x: 220,
      y: 120,
      width: 400,
      height: 300,
      rotation: 30,
      fills: [
        { type: 'SOLID', color: { r: 0.95, g: 0.95, b: 0.97, a: 1 }, visible: true, opacity: 1 }
      ]
    })
    const vector = store.graph.createNode('VECTOR', frame.id, {
      name: 'Edited vector',
      x: 60,
      y: 80,
      width: 200,
      height: 100,
      rotation: 20,
      fills: [blue],
      fillGeometry: [
        { windingRule: 'NONZERO', commandsBlob: rectBlob(0, 0, 100, 100) },
        { windingRule: 'NONZERO', commandsBlob: rectBlob(100, 0, 100, 100) }
      ],
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 100 },
          { x: 0, y: 100 },
          { x: 100, y: 0 },
          { x: 200, y: 0 },
          { x: 200, y: 100 },
          { x: 100, y: 100 }
        ],
        segments: [
          { start: 0, end: 1, tangentStart: { x: 20, y: 20 }, tangentEnd: { x: -20, y: 0 } },
          { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
          { start: 2, end: 3, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
          { start: 3, end: 0, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
          { start: 4, end: 5, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
          { start: 5, end: 6, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
          { start: 6, end: 7, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
          { start: 7, end: 4, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
        ],
        regions: [
          { windingRule: 'NONZERO', loops: [[0, 1, 2, 3]] },
          { windingRule: 'NONZERO', loops: [[4, 5, 6, 7]], fills: [orange] }
        ]
      }
    })

    store.enterNodeEditMode(vector.id)
    const editState = store.getNodeEditState()
    if (editState) editState.vertices[6].x += 30
    store.requestRender()
  })
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  const buffer = await editor.canvas.screenshotCanvasRegion()
  expect(buffer).toMatchSnapshot('vector-edit-mode-overlay.png')
})

// Figma desktop, live: a handle on a point is drawn above it, its line over its own point too, and
// a press there takes the handle.
test('vector edit mode draws handles above the points', async () => {
  await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const stroke = {
      type: 'SOLID' as const,
      color: { r: 0, g: 0, b: 0, a: 1 },
      visible: true,
      opacity: 1
    }
    const vector = store.graph.createNode('VECTOR', store.state.currentPageId, {
      name: 'Handle on a point',
      x: 200,
      y: 160,
      width: 200,
      height: 100,
      fills: [],
      strokes: [{ ...stroke, weight: 1, align: 'CENTER' }],
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 100 },
          { x: 200, y: 0 }
        ],
        segments: [
          { start: 0, end: 1, tangentStart: { x: 100, y: 100 }, tangentEnd: { x: 0, y: -60 } },
          { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
        ],
        regions: []
      }
    })
    store.enterNodeEditMode(vector.id)
    const editState = store.getNodeEditState()
    if (editState) editState.selectedVertexIndices = new Set([0])
    store.requestRender()
  })
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  const image = await editor.canvas.screenshotCanvasRegion()
  // The snapshot comparison tolerates a few pixels, so read the selected point's centre: the grey
  // of its handle line, not the point's blue.
  const [red, green, blue] = await editor.page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(
      await (await fetch(`data:image/png;base64,${base64}`)).blob()
    )
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
    if (!context) throw new Error('2D canvas unavailable')
    context.drawImage(bitmap, 0, 0)
    const at = (value: number) => value * devicePixelRatio
    return Array.from(context.getImageData(at(200), at(160), 1, 1).data)
  }, fromUint8Array(image))
  expect(Math.abs(red - blue) + Math.abs(green - blue)).toBeLessThan(20)
  expect(image).toMatchSnapshot('vector-edit-handle-on-point.png')
})

test('a Pen-created Bézier commits a vertex drag on mouseup', async () => {
  await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.exitNodeEditMode(true)
    store.setTool('PEN')
  })
  await editor.canvas.waitForRender()
  const box = await editor.canvas.canvas.boundingBox()
  if (!box) throw new Error('Canvas bounds unavailable')

  await editor.page.mouse.click(box.x + 180, box.y + 180)
  await editor.page.mouse.move(box.x + 240, box.y + 140)
  await editor.page.mouse.down()
  await editor.page.mouse.move(box.x + 280, box.y + 120, { steps: 4 })
  await editor.page.mouse.up()

  await editor.page.mouse.move(box.x + 420, box.y + 320)
  await editor.page.mouse.down()
  await editor.page.mouse.move(box.x + 460, box.y + 360, { steps: 4 })
  await editor.page.mouse.up()
  const penBeforeCommit = await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    return { tool: store?.state.activeTool, vertices: store?.state.penState?.vertices.length ?? 0 }
  })
  expect(penBeforeCommit.tool).toBe('PEN')
  expect(penBeforeCommit.vertices).toBeGreaterThanOrEqual(2)
  await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.penCommit(false)
  })
  await editor.canvas.waitForRender()

  const vectorId = await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const page = store.graph.getNode(store.state.currentPageId)
    const vector = page?.childIds
      .map((id: string) => store.graph.getNode(id))
      .find((node) => node?.type === 'VECTOR')
    if (!vector) throw new Error('Pen did not create a vector')
    return vector.id
  })

  await editor.page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.enterNodeEditMode(id)
  }, vectorId)
  await editor.canvas.waitForRender()

  const vertex = await editor.page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    const node = store?.graph.getNode(id)
    const edit = store?.getNodeEditState?.()
    if (!node || node.type !== 'VECTOR' || !edit) throw new Error('Vector edit state unavailable')
    const point = edit.vertices[0]
    return { x: point.x, y: point.y, before: node.vectorNetwork?.vertices[0] ?? null }
  }, vectorId)
  await editor.page.mouse.move(box.x + vertex.x, box.y + vertex.y)
  await editor.page.mouse.down()
  await editor.page.mouse.move(box.x + vertex.x + 35, box.y + vertex.y + 20, { steps: 5 })
  await editor.page.mouse.up()

  const result = await editor.page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    const edit = store?.getNodeEditState?.()
    const node = store?.graph.getNode(id)
    return {
      editMode: edit !== null && edit !== undefined,
      editVertex: edit?.vertices[0] ?? null,
      graphVertex: node?.type === 'VECTOR' ? (node.vectorNetwork?.vertices[0] ?? null) : null
    }
  }, vectorId)
  expect(result.editMode).toBe(true)
  expect(result.editVertex).not.toEqual(vertex.before)
  expect(result.graphVertex).not.toEqual(vertex.before)
})
test('dragging a vector point snaps to sibling bounds and clears guides on release', async () => {
  await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const pageId = store.state.currentPageId
    const vector = store.graph.createNode('VECTOR', pageId, {
      name: 'Snap source',
      x: 100,
      y: 100,
      width: 100,
      height: 100,
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 100 }
        ],
        segments: [
          { start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
          { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
        ],
        regions: []
      }
    })
    store.graph.createNode('RECTANGLE', pageId, {
      name: 'Snap target',
      x: 300,
      y: 80,
      width: 100,
      height: 140
    })
    store.enterNodeEditMode(vector.id)
  })
  await editor.canvas.waitForRender()

  const box = await editor.canvas.canvas.boundingBox()
  if (!box) throw new Error('Canvas bounds unavailable')
  await editor.page.mouse.move(box.x + 100, box.y + 100)
  await editor.page.mouse.down()
  await editor.page.mouse.move(box.x + 297, box.y + 100, { steps: 12 })

  const duringDrag = await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    const editState = store?.getNodeEditState()
    return {
      vertex: editState?.vertices[0],
      guides: store?.state.snapGuides ?? []
    }
  })
  expect(duringDrag.vertex).toMatchObject({ x: 300, y: 100 })
  expect(duringDrag.guides).toContainEqual({ axis: 'x', position: 300, from: 80, to: 220 })

  await editor.page.mouse.up()
  await expect
    .poll(() =>
      editor.page.evaluate(() => window.openPencil?.getStore?.().state.snapGuides.length ?? -1)
    )
    .toBe(0)
  const committed = await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    const editState = store?.getNodeEditState()
    const nodeId = editState?.nodeId
    const node = nodeId ? store?.graph.getNode(nodeId) : null
    return {
      editMode: editState !== null && editState !== undefined,
      vertex: editState?.vertices[0] ?? null,
      graphVertex: node?.type === 'VECTOR' ? (node.vectorNetwork?.vertices[0] ?? null) : null,
      guides: store?.state.snapGuides ?? []
    }
  })
  expect(committed.editMode).toBe(true)
  expect(committed.vertex).toMatchObject({ x: 300, y: 100 })
  expect(committed.graphVertex).not.toBeNull()
  expect(committed.guides).toEqual([])
  const committedVertex = committed.vertex
  await editor.page.mouse.move(box.x + 420, box.y + 260, { steps: 5 })
  expect(
    await editor.page.evaluate(
      () => window.openPencil?.getStore?.()?.getNodeEditState()?.vertices[0] ?? null
    )
  ).toEqual(committedVertex)

  await editor.page.mouse.move(box.x + 300, box.y + 100)
  await editor.page.mouse.down()
  await editor.page.keyboard.down('Control')
  await editor.page.mouse.move(box.x + 297, box.y + 100, { steps: 3 })
  const withControl = await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    return {
      vertex: store?.getNodeEditState()?.vertices[0],
      guides: store?.state.snapGuides ?? []
    }
  })
  expect(withControl.vertex).toMatchObject({ x: 297, y: 100 })
  expect(withControl.guides).toEqual([])
  await editor.page.keyboard.up('Control')
  await editor.page.mouse.up()

  editor.canvas.assertNoErrors()
})

// Figma desktop 126: dragging a straight segment puts a point where it was pressed and drags it.
test('dragging a straight segment bends it at a new point', async () => {
  await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const zero = { x: 0, y: 0 }
    const vector = store.graph.createNode('VECTOR', store.state.currentPageId, {
      name: 'Line',
      x: 100,
      y: 100,
      width: 100,
      height: 1,
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 0 }
        ],
        segments: [{ start: 0, end: 1, tangentStart: zero, tangentEnd: zero }],
        regions: []
      }
    })
    store.enterNodeEditMode(vector.id)
  })
  await editor.canvas.waitForRender()

  const box = await editor.canvas.canvas.boundingBox()
  if (!box) throw new Error('Canvas bounds unavailable')
  await editor.page.mouse.move(box.x + 130, box.y + 100)
  await editor.page.mouse.down()
  await editor.page.mouse.move(box.x + 130, box.y + 60, { steps: 8 })
  await editor.page.mouse.up()

  const path = await editor.page.evaluate(() => {
    const editState = window.openPencil?.getStore?.().getNodeEditState()
    return {
      vertices: editState?.vertices.map(({ x, y }) => ({ x: Math.round(x), y: Math.round(y) })),
      segments: editState?.segments.length,
      selected: [...(editState?.selectedVertexIndices ?? [])]
    }
  })
  expect(path).toEqual({
    vertices: [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 130, y: 60 }
    ],
    segments: 2,
    selected: [2]
  })
  editor.canvas.assertNoErrors()
})

// Undo mid-drag takes back the drag so far; the moves and release after it change nothing.
test('undo during a point drag in vector edit mode ends the drag', async () => {
  await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const zero = { x: 0, y: 0 }
    const vector = store.graph.createNode('VECTOR', store.state.currentPageId, {
      name: 'Line',
      x: 100,
      y: 100,
      width: 100,
      height: 1,
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 0 }
        ],
        segments: [{ start: 0, end: 1, tangentStart: zero, tangentEnd: zero }],
        regions: []
      }
    })
    store.enterNodeEditMode(vector.id)
  })
  await editor.canvas.waitForRender()
  const read = () =>
    editor.page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      const vertices = store?.getNodeEditState()?.vertices
      return {
        vertices: vertices?.map(({ x, y }) => ({ x: Math.round(x), y: Math.round(y) })),
        redo: store?.undo.canRedo
      }
    })

  const box = await editor.canvas.canvas.boundingBox()
  if (!box) throw new Error('Canvas bounds unavailable')
  await editor.page.mouse.move(box.x + 200, box.y + 100)
  await editor.page.mouse.down()
  await editor.page.mouse.move(box.x + 200, box.y + 140, { steps: 6 })
  expect((await read()).vertices?.[1]).toEqual({ x: 200, y: 140 })
  await editor.page.keyboard.press('ControlOrMeta+z')
  await editor.page.mouse.move(box.x + 240, box.y + 180, { steps: 6 })
  await editor.page.mouse.up()

  expect(await read()).toEqual({
    vertices: [
      { x: 100, y: 100 },
      { x: 200, y: 100 }
    ],
    redo: true
  })
  editor.canvas.assertNoErrors()
})

test('Enter opens a selected vector’s path, but not one an instance draws from its component', async () => {
  const scene = vectorEditDriver(() => editor.page)
  const ids = await scene.build()
  const editedAfterEnter = async (id: string) => {
    await scene.select(id)
    await editor.page.keyboard.press('Enter')
    const edited = await scene.editedNode()
    await scene.closeEdit()
    return edited
  }
  expect(await editedAfterEnter(ids.vector)).toBe(ids.vector)
  expect(await editedAfterEnter(ids.copy)).toBeNull()
})

// Figma desktop 126: undo after leaving opens the path again, then takes back its changes one by
// one, and undo past the first change leaves it.
test('undo after leaving vector edit mode opens the path again and steps back through it', async () => {
  await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const zero = { x: 0, y: 0 }
    const vector = store.graph.createNode('VECTOR', store.state.currentPageId, {
      name: 'Line',
      x: 100,
      y: 100,
      width: 100,
      height: 1,
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 0 }
        ],
        segments: [{ start: 0, end: 1, tangentStart: zero, tangentEnd: zero }],
        regions: []
      }
    })
    store.enterNodeEditMode(vector.id)
  })
  await editor.canvas.waitForRender()
  const box = await editor.canvas.canvas.boundingBox()
  if (!box) throw new Error('Canvas bounds unavailable')
  const { mouse, keyboard } = editor.page
  const end = () =>
    editor.page.evaluate(() => {
      const point = window.openPencil?.getStore?.().getNodeEditState()?.vertices[1]
      return point ? [Math.round(point.x), Math.round(point.y)] : null
    })

  await mouse.move(box.x + 200, box.y + 100)
  await mouse.down()
  await mouse.move(box.x + 200, box.y + 140, { steps: 8 })
  await mouse.up()
  await keyboard.press('Enter')
  expect(await end()).toBeNull()

  await keyboard.press('ControlOrMeta+z')
  expect(await end()).toEqual([200, 140])
  await keyboard.press('ControlOrMeta+z')
  expect(await end()).toEqual([200, 100])
  await keyboard.press('ControlOrMeta+z')
  expect(await end()).toBeNull()

  for (let i = 0; i < 3; i++) await keyboard.press('ControlOrMeta+Shift+z')
  expect(await end()).toBeNull()
  const height = await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    const [line] = store?.graph.getChildren(store.state.currentPageId) ?? []
    return Math.round(line?.height ?? 0)
  })
  expect(height).toBe(40)
})
