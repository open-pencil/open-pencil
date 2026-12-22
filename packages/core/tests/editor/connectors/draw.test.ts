import { describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { createSceneGeometry } from '@open-pencil/core/geometry'
import {
  boundEndpoint,
  connectorRoute,
  createConnector,
  freeEndpoint
} from '@open-pencil/scene-graph/connectors'
import {
  createShapeWithText,
  createSticky,
  generatedFrameText,
  stickySublayers
} from '@open-pencil/scene-graph/generated'

import { connectorAttachment, magnetAt } from '#core/editor/connectors/attach'

function setup() {
  const editor = createEditor()
  const page = editor.state.currentPageId
  const a = editor.graph.createNode('RECTANGLE', page, { x: 0, y: 0, width: 200, height: 200 })
  const b = editor.graph.createNode('RECTANGLE', page, { x: 500, y: 100, width: 200, height: 200 })
  return { editor, page, a, b }
}

function connectors(editor: ReturnType<typeof createEditor>) {
  return [...editor.graph.getAllNodes()].filter((node) => node.type === 'CONNECTOR')
}

const BOX = { x: 0, y: 0, width: 200, height: 200 }

// Measured by dragging a connector end in Figma Design onto 200 and 400 px squares at 100% and
// 200% on 2026-10-25.
describe('where a connector end attaches', () => {
  test('points inside take the nearest side, ties going top, right, bottom, then left', () => {
    expect(magnetAt(BOX, { x: 100, y: 30 }, 1)).toBe('TOP')
    expect(magnetAt(BOX, { x: 30, y: 100 }, 1)).toBe('LEFT')
    expect(magnetAt(BOX, { x: 150, y: 60 }, 1)).toBe('RIGHT')
    expect(magnetAt(BOX, { x: 40, y: 4 }, 1)).toBe('TOP')
    expect(magnetAt(BOX, { x: 196, y: 10 }, 1)).toBe('RIGHT')
    expect(magnetAt(BOX, { x: 50, y: 50 }, 1)).toBe('TOP')
    expect(magnetAt(BOX, { x: 60, y: 140 }, 1)).toBe('BOTTOM')
    expect(magnetAt(BOX, { x: 200, y: 0 }, 1)).toBe('TOP')
  })

  test('within 24 units of the centre an end attaches by any side, at any size and zoom', () => {
    expect(magnetAt(BOX, { x: 100, y: 77 }, 1)).toBe('AUTO')
    expect(magnetAt(BOX, { x: 115, y: 115 }, 1)).toBe('AUTO')
    expect(magnetAt(BOX, { x: 100, y: 76 }, 1)).toBe('TOP')
    expect(magnetAt(BOX, { x: 80, y: 80 }, 1)).toBe('TOP')
    expect(magnetAt(BOX, { x: 100, y: 77 }, 2)).toBe('AUTO')
    const large = { x: 0, y: 0, width: 400, height: 400 }
    expect(magnetAt(large, { x: 200, y: 177 }, 1)).toBe('AUTO')
    expect(magnetAt(large, { x: 200, y: 176 }, 1)).toBe('TOP')
  })

  test('within 8 screen px outside an end takes the side it is past, and further out stays free', () => {
    expect(magnetAt(BOX, { x: 40, y: -7 }, 1)).toBe('TOP')
    expect(magnetAt(BOX, { x: 204, y: 0 }, 1)).toBe('RIGHT')
    expect(magnetAt(BOX, { x: -4, y: -4 }, 1)).toBe('TOP')
    expect(magnetAt(BOX, { x: -5, y: 0 }, 1)).toBe('LEFT')
    expect(magnetAt(BOX, { x: 100, y: -8.5 }, 1)).toBeNull()
    expect(magnetAt(BOX, { x: -8, y: -8 }, 1)).toBeNull()
    expect(magnetAt(BOX, { x: 100, y: -3 }, 2)).toBe('TOP')
    expect(magnetAt(BOX, { x: 100, y: -4.5 }, 2)).toBeNull()
  })

  test('a straight connector attaches by centres', () => {
    const { editor, page, a } = setup()
    const { endpoint } = connectorAttachment(
      editor.graph,
      page,
      { x: 30, y: 16 },
      {
        zoom: 1,
        straight: true
      }
    )
    expect(endpoint).toEqual({ nodeId: a.id, magnet: 'CENTER', position: { x: 0, y: 0 } })
  })

  test('⌘ pins an end at the point, held within the layer, and Shift centres it', () => {
    const { editor, page, a } = setup()
    const at = (x: number, y: number, modifiers: { pin?: boolean; centre?: boolean }) =>
      connectorAttachment(editor.graph, page, { x, y }, { zoom: 1, ...modifiers }).endpoint
    expect(at(60, 40, { pin: true })).toEqual({
      nodeId: a.id,
      magnet: 'NONE',
      position: { x: 60, y: 40 }
    })
    expect(at(100, -4, { pin: true })).toEqual({
      nodeId: a.id,
      magnet: 'NONE',
      position: { x: 100, y: 0 }
    })
    expect(at(100, -20, { pin: true }).nodeId).toBeNull()
    expect(at(60, 40, { centre: true })).toMatchObject({ nodeId: a.id, magnet: 'CENTER' })
  })
})

// Measured with FigJam's connector tool on a 400 × 320 section at 100% on 2026-10-19.
describe('where a connector end attaches inside a section', () => {
  const SECTION = { x: 0, y: 0, width: 400, height: 320 }

  test('near its outline it attaches as to any layer', () => {
    expect(magnetAt(SECTION, { x: 212, y: 10 }, 1, true)).toBe('TOP')
    expect(magnetAt(SECTION, { x: 220, y: 10 }, 1, true)).toBe('AUTO_HORIZONTAL')
    expect(magnetAt(SECTION, { x: 200, y: 312 }, 1, true)).toBe('BOTTOM')
  })

  test('near its centre it takes the nearest side, and elsewhere it is pinned', () => {
    expect(magnetAt(SECTION, { x: 200, y: 160 }, 1, true)).toBe('TOP')
    expect(magnetAt(SECTION, { x: 216, y: 160 }, 1, true)).toBe('TOP')
    expect(magnetAt(SECTION, { x: 224, y: 160 }, 1, true)).toBe('ABSOLUTE')
    expect(magnetAt(SECTION, { x: 20, y: 168 }, 1, true)).toBe('ABSOLUTE')
    expect(magnetAt(SECTION, { x: 40, y: 288 }, 1, true)).toBe('ABSOLUTE')
  })

  test("a pinned end keeps the point in the section's own axes", () => {
    const editor = createEditor()
    const page = editor.state.currentPageId
    const section = editor.graph.createNode('SECTION', page, {
      x: 480,
      y: -100,
      width: 400,
      height: 320
    })
    expect(connectorAttachment(editor.graph, page, { x: 520, y: 158 }, { zoom: 1 })).toEqual({
      endpoint: { nodeId: section.id, magnet: 'ABSOLUTE', position: { x: 40, y: 258 } },
      target: { nodeId: section.id, magnet: 'ABSOLUTE' }
    })
    editor.dispose()
  })
})

describe('the connector tool', () => {
  test('a drag from one layer to another joins them in one undo step and stays on', () => {
    const { editor, a, b } = setup()
    editor.setTool('CONNECTOR')
    editor.connectorBegin(100, 100)
    editor.connectorDrag(300, 150)
    editor.connectorDrag(600, 200)
    editor.connectorRelease(600, 200, true)
    const [connector] = connectors(editor)
    expect(connector.connectorStart).toMatchObject({ nodeId: a.id, magnet: 'AUTO' })
    expect(connector.connectorEnd).toMatchObject({ nodeId: b.id, magnet: 'AUTO' })
    expect([connector.connectorStartCap, connector.connectorEndCap]).toEqual([
      'NONE',
      'ARROW_LINES'
    ])
    expect(editor.state.activeTool).toBe('CONNECTOR')
    editor.undoAction()
    expect(connectors(editor)).toHaveLength(0)
    editor.redoAction()
    expect(connectors(editor)).toHaveLength(1)
  })

  test('a drag within one layer keeps a connector from side to side, as FigJam does', () => {
    const { editor, a } = setup()
    editor.setTool('CONNECTOR')
    editor.connectorBegin(45, 100)
    editor.connectorDrag(155, 100)
    editor.connectorRelease(155, 100, true)
    const [connector] = connectors(editor)
    expect(connector.connectorStart).toMatchObject({ nodeId: a.id, magnet: 'LEFT' })
    expect(connector.connectorEnd).toMatchObject({ nodeId: a.id, magnet: 'RIGHT' })
  })

  test('a click starts a connector that follows the pointer to the next click', () => {
    const { editor, b } = setup()
    editor.setTool('CONNECTOR')
    editor.connectorBegin(300, 400)
    editor.connectorRelease(300, 400, false)
    expect(connectors(editor)).toHaveLength(0)
    editor.connectorHover(450, 400)
    expect(connectors(editor)).toHaveLength(1)
    editor.connectorBegin(600, 200)
    editor.connectorRelease(600, 200, false)
    const [connector] = connectors(editor)
    expect(connector.connectorStart).toMatchObject({ nodeId: null, position: { x: 300, y: 400 } })
    expect(connector.connectorEnd).toMatchObject({ nodeId: b.id })
  })

  test('changing tool drops a connector a click started', () => {
    const { editor, a } = setup()
    editor.select([a.id])
    editor.setTool('CONNECTOR')
    editor.connectorBegin(300, 400)
    editor.connectorRelease(300, 400, false)
    editor.connectorHover(450, 400)
    editor.setTool('SELECT')
    expect(connectors(editor)).toHaveLength(0)
    expect(editor.undo.isRecording).toBe(false)
    // The selection the drawing cleared comes back.
    expect([...editor.state.selectedIds]).toEqual([a.id])
  })

  test('changing pages cancels a quick-add drag without selecting the old shape', async () => {
    const { editor, a } = setup()
    const other = editor.graph.addPage('Second')
    editor.select([a.id])
    editor.connectorBeginFromShape(a.id, 'RIGHT')
    editor.connectorDrag(350, 100)
    await editor.switchPage(other.id)
    editor.connectorRelease(400, 100, true)
    expect(editor.undo.isRecording).toBe(false)
    expect(connectors(editor)).toHaveLength(0)
    expect(editor.state.selectedIds.size).toBe(0)
    editor.dispose()
  })
})

describe('dragging a connector end', () => {
  test('attaches it where it is dropped, and undo puts it back', () => {
    const { editor, a, b } = setup()
    editor.setTool('CONNECTOR')
    editor.connectorBegin(100, 100)
    editor.connectorRelease(900, 600, true)
    const [connector] = connectors(editor)
    expect(connector.connectorEnd?.nodeId).toBeNull()
    editor.setTool('SELECT')
    editor.connectorEndpointBegin(connector.id, 'connectorEnd')
    editor.connectorEndpointDrag(600, 200)
    expect(editor.state.connectorTarget).toEqual({ nodeId: b.id, magnet: 'AUTO' })
    editor.connectorEndpointCommit()
    expect(editor.graph.getNode(connector.id)?.connectorEnd?.nodeId).toBe(b.id)
    expect(editor.state.connectorTarget).toBeNull()
    editor.undoAction()
    expect(editor.graph.getNode(connector.id)?.connectorEnd?.nodeId).toBeNull()
    expect(editor.graph.getNode(connector.id)?.connectorStart?.nodeId).toBe(a.id)
  })
})

describe('dropping a connector end', () => {
  function framed() {
    const editor = createEditor()
    const page = editor.state.currentPageId
    const frame = editor.graph.createNode('FRAME', page, { x: 0, y: 0, width: 1000, height: 600 })
    const a = editor.graph.createNode('RECTANGLE', frame.id, {
      x: 100,
      y: 100,
      width: 200,
      height: 200
    })
    const b = editor.graph.createNode('RECTANGLE', frame.id, {
      x: 600,
      y: 100,
      width: 200,
      height: 200
    })
    const connector = createConnector(editor.graph, frame.id, {
      start: boundEndpoint(a.id),
      end: boundEndpoint(b.id)
    })
    return { editor, frame, a, b, connector }
  }

  function dropEnd(editor: ReturnType<typeof createEditor>, id: string, x: number, y: number) {
    editor.connectorEndpointBegin(id, 'connectorEnd')
    editor.connectorEndpointDrag(x, y)
    editor.connectorEndpointCommit()
  }

  test('in the frame the connector sits in stays free there', () => {
    const { editor, connector } = framed()
    dropEnd(editor, connector.id, 500, 500)
    expect(editor.graph.getNode(connector.id)?.connectorEnd).toEqual(freeEndpoint(500, 500))
  })

  test('on a layer inside a frame attaches to that layer', () => {
    const { editor, connector } = framed()
    const c = editor.graph.createNode(
      'RECTANGLE',
      editor.graph.getNode(connector.id)?.parentId ?? '',
      {
        x: 350,
        y: 400,
        width: 150,
        height: 150
      }
    )
    dropEnd(editor, connector.id, 425, 475)
    expect(editor.graph.getNode(connector.id)?.connectorEnd).toMatchObject({
      nodeId: c.id,
      magnet: 'AUTO'
    })
  })

  test('on a layer outside a frame that does not clip attaches to that layer', () => {
    const { editor, frame, connector } = framed()
    editor.graph.updateNode(frame.id, { clipsContent: false })
    const outside = editor.graph.createNode('RECTANGLE', frame.id, {
      x: 1100,
      y: 100,
      width: 100,
      height: 100
    })
    dropEnd(editor, connector.id, 1150, 150)
    expect(editor.graph.getNode(connector.id)?.connectorEnd).toMatchObject({
      nodeId: outside.id,
      magnet: 'AUTO'
    })
  })

  test('pressing and releasing an end without moving keeps a connector whose ends share a layer', () => {
    const { editor, a, connector } = framed()
    editor.graph.updateNode(connector.id, { connectorEnd: boundEndpoint(a.id, 'RIGHT') })
    editor.connectorEndpointBegin(connector.id, 'connectorEnd')
    editor.connectorEndpointCommit()
    expect(editor.graph.getNode(connector.id)).toBeDefined()
  })

  test('on the layer its other end joins deletes the connector, and undo brings it back', () => {
    const { editor, a, b, connector } = framed()
    dropEnd(editor, connector.id, 200, 200)
    expect(editor.graph.getNode(connector.id)).toBeUndefined()
    editor.undoAction()
    const restored = editor.graph.getNode(connector.id)
    expect(restored?.connectorStart?.nodeId).toBe(a.id)
    expect(restored?.connectorEnd?.nodeId).toBe(b.id)
  })
})

describe('quick add connected shapes', () => {
  test('adds a nested shape on the page, preserving its world rotation and undoing in one step', () => {
    const editor = createEditor()
    const page = editor.state.currentPageId
    const frame = editor.graph.createNode('FRAME', page, {
      x: 100,
      y: 200,
      width: 400,
      height: 400,
      rotation: 90,
      clipsContent: true
    })
    const node = editor.graph.createNode('RECTANGLE', frame.id, {
      x: 20,
      y: 30,
      width: 80,
      height: 60,
      rotation: 30
    })
    const geometry = createSceneGeometry(editor.graph)
    const center = geometry.toWorld(node, { x: 40, y: 30 })
    const delta = geometry.direction(node, { x: 224, y: 0 })
    const id = editor.quickAddConnectedShape(node.id, 'RIGHT')
    if (!id) throw new Error('quick add did not create a shape')
    const copy = editor.graph.getNode(id)
    if (!copy) throw new Error('quick add did not preserve the copy')
    expect(copy.parentId).toBe(page)
    const placed = createSceneGeometry(editor.graph).toWorld(copy, { x: 40, y: 30 })
    expect(placed.x).toBeCloseTo(center.x + delta.x)
    expect(placed.y).toBeCloseTo(center.y + delta.y)
    expect(copy.rotation).toBeCloseTo(120)
    expect(connectors(editor)[0]?.connectorStart?.nodeId).toBe(node.id)
    editor.undoAction()
    expect(editor.graph.getNode(id)).toBeUndefined()
    expect(connectors(editor)).toHaveLength(0)
    editor.dispose()
  })
  test('copies and connects a rotated shape along its right edge', () => {
    const editor = createEditor()
    const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
      x: 100,
      y: 100,
      width: 200,
      height: 100,
      rotation: 90
    })
    const id = editor.quickAddConnectedShape(node.id, 'RIGHT')
    if (!id) throw new Error('quick add did not create a shape')
    const copy = editor.graph.getNode(id)
    if (!copy) throw new Error('quick add did not preserve the copy')
    expect(copy.x).toBeCloseTo(100)
    expect(copy.y).toBeCloseTo(444)
    expect(copy.rotation).toBe(90)
    const [connector] = connectors(editor)
    expect(connector.connectorStart).toMatchObject({ nodeId: node.id, magnet: 'BOTTOM' })
    expect(connector.connectorEnd).toMatchObject({ nodeId: id, magnet: 'TOP' })
    expect(connectorRoute(editor.graph, connector)?.pieces).toHaveLength(1)
    editor.dispose()
  })
  test.each([
    ['TOP', 0, -344, 'BOTTOM'],
    ['BOTTOM', 0, 344, 'TOP'],
    ['LEFT', -344, 0, 'RIGHT']
  ] as const)('adds a connected shape on the %s side', (side, x, y, opposite) => {
    const editor = createEditor()
    const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
      width: 200,
      height: 200
    })
    const id = editor.quickAddConnectedShape(node.id, side)
    if (!id) throw new Error('quick add did not create a shape')
    expect(editor.graph.getNode(id)).toMatchObject({ x, y })
    const [connector] = connectors(editor)
    expect(connector.connectorStart?.magnet).toBe(side)
    expect(connector.connectorEnd?.magnet).toBe(opposite)
    editor.dispose()
  })

  test('joins a shape inside a frame at the destination without covering it with a copy', () => {
    const { editor, page, a } = setup()
    const frame = editor.graph.createNode('FRAME', page, { x: 260, width: 240, height: 240 })
    const destination = editor.graph.createNode('RECTANGLE', frame.id, {
      x: 20,
      width: 200,
      height: 200
    })
    expect(editor.quickAddConnectedShape(a.id, 'RIGHT')).toBe(destination.id)
    const [connector] = connectors(editor)
    expect(connector.connectorEnd?.nodeId).toBe(destination.id)
    editor.undoAction()
    expect(editor.graph.getNode(destination.id)?.parentId).toBe(frame.id)
    editor.dispose()
  })

  test('joins an existing shape at the destination instead of placing a copy', () => {
    const { editor, page, a } = setup()
    const destination = editor.graph.createNode('RECTANGLE', page, {
      x: 280,
      y: 0,
      width: 200,
      height: 200
    })
    const id = editor.quickAddConnectedShape(a.id, 'RIGHT')
    expect(id).toBe(destination.id)
    expect(connectors(editor)[0]?.connectorEnd?.nodeId).toBe(destination.id)
    editor.undoAction()
    expect(editor.graph.getNode(destination.id)).toBeDefined()
    editor.dispose()
  })

  test('copies a shape to the right and connects it in one undo step', () => {
    const { editor, a } = setup()
    editor.select([a.id])
    const copyId = editor.quickAddConnectedShape(a.id, 'RIGHT')
    if (!copyId) throw new Error('quick add did not create a shape')
    const copy = editor.graph.getNode(copyId)
    expect(copy).toMatchObject({ type: 'RECTANGLE', x: 344, y: 0, width: 200, height: 200 })
    const [connector] = connectors(editor)
    expect(connector.connectorStart).toMatchObject({ nodeId: a.id, magnet: 'RIGHT' })
    expect(connector.connectorEnd).toMatchObject({ nodeId: copyId, magnet: 'LEFT' })
    editor.undoAction()
    expect(editor.graph.getNode(copyId)).toBeUndefined()
    expect(connectors(editor)).toHaveLength(0)
    editor.redoAction()
    expect(editor.graph.getNode(copyId)).toBeDefined()
    expect(connectors(editor)).toHaveLength(1)
    editor.dispose()
  })

  test('clears generated text on quick-added FigJam shapes and stickies while keeping style and author', () => {
    const editor = createEditor()
    const page = editor.state.currentPageId
    const shape = createShapeWithText(
      editor.graph,
      page,
      { shapeWithTextType: 'DIAMOND', name: 'Start', autoRename: true },
      { text: 'Start' }
    )
    const copyId = editor.quickAddConnectedShape(shape.id, 'RIGHT')
    if (!copyId) throw new Error('quick add did not create a shape')
    const copy = editor.graph.getNode(copyId)
    expect(copy).toMatchObject({
      type: 'SHAPE_WITH_TEXT',
      shapeWithTextType: 'DIAMOND',
      name: 'Shape with text'
    })
    expect(copy && generatedFrameText(editor.graph, copy)?.text).toBe('')

    const sticky = createSticky(editor.graph, page, { text: 'Idea 1', author: 'Ada' }, { y: 400 })
    editor.graph.updateNode(sticky.id, { name: 'Idea 1', autoRename: true })
    const stickyCopyId = editor.quickAddConnectedShape(sticky.id, 'RIGHT')
    if (!stickyCopyId) throw new Error('quick add did not create a sticky')
    const stickyCopy = editor.graph.getNode(stickyCopyId)
    expect(stickyCopy).toMatchObject({ type: 'STICKY', name: 'Sticky' })
    const parts = stickyCopy && stickySublayers(editor.graph, stickyCopy)
    expect(parts?.body.text).toBe('')
    expect(parts?.author.text).toBe('Ada')
    editor.dispose()
  })

  test('clicking a side twice selects the joined shape instead of stacking a second connector', () => {
    const { editor, a } = setup()
    const copyId = editor.quickAddConnectedShape(a.id, 'RIGHT')
    const step = editor.undo.peekUndo()
    editor.select([a.id])
    expect(editor.quickAddConnectedShape(a.id, 'RIGHT')).toBe(copyId)
    expect([...editor.state.selectedIds]).toEqual([copyId ?? ''])
    expect(connectors(editor)).toHaveLength(1)
    expect(editor.undo.peekUndo()).toBe(step)
    editor.dispose()
  })

  test('a copy stays in the section around its shape, and goes on the page outside it', () => {
    const editor = createEditor()
    const page = editor.state.currentPageId
    const section = editor.graph.createNode('SECTION', page, {
      x: 100,
      y: 100,
      width: 600,
      height: 400
    })
    const shape = createShapeWithText(editor.graph, section.id, { x: 20, y: 20 })
    const inside = editor.graph.getNode(editor.quickAddConnectedShape(shape.id, 'RIGHT') ?? '')
    expect(inside).toMatchObject({ parentId: section.id, x: 340, y: 20 })
    const outside = editor.graph.getNode(editor.quickAddConnectedShape(shape.id, 'BOTTOM') ?? '')
    expect(outside).toMatchObject({ parentId: page, x: 120, y: 440 })
    editor.dispose()
  })

  test('a copied label keeps no list of the text it was cleared of', () => {
    const editor = createEditor()
    const shape = createShapeWithText(editor.graph, editor.state.currentPageId, {}, { text: 'One' })
    const label = generatedFrameText(editor.graph, shape)
    if (!label) throw new Error('Missing label')
    editor.graph.updateNode(label.id, {
      textParagraphs: [{ listType: 'UNORDERED', indentation: 1 }]
    })
    const copy = editor.graph.getNode(editor.quickAddConnectedShape(shape.id, 'RIGHT') ?? '')
    const copied = copy && generatedFrameText(editor.graph, copy)
    expect([copied?.text, copied?.textParagraphs]).toEqual(['', []])
    editor.dispose()
  })

  test('a copied label follows no variable its source follows', () => {
    const editor = createEditor()
    const { graph } = editor
    const collection = graph.createCollection('Words')
    const variable = graph.createVariable('Title', 'STRING', collection.id, 'One')
    const shape = createShapeWithText(graph, editor.state.currentPageId, {}, { text: 'One' })
    const label = generatedFrameText(graph, shape)
    if (!label) throw new Error('Missing label')
    graph.bindVariable(label.id, 'text', variable.id)
    const copy = graph.getNode(editor.quickAddConnectedShape(shape.id, 'RIGHT') ?? '')
    const copied = copy && generatedFrameText(graph, copy)
    expect(copied?.boundVariables.text).toBeUndefined()
    expect(graph.getNode(label.id)?.boundVariables.text).toBe(variable.id)
    editor.dispose()
  })

  test('a host that takes the connector tool away ends a connector begun at a handle', () => {
    const { editor, a } = setup()
    editor.setDocumentKind('board')
    editor.select([a.id])
    editor.connectorBeginFromShape(a.id, 'RIGHT')
    editor.setHostRestrictions({ tools: new Set(['SELECT', 'HAND', 'CONNECTOR']) })
    editor.connectorDrag(350, 100)
    expect(connectors(editor)).toHaveLength(1)
    editor.setHostRestrictions({ tools: new Set(['SELECT', 'HAND']) })
    expect(editor.connectorRelease(350, 100, true)).toBeNull()
    expect(connectors(editor)).toHaveLength(0)
    expect(editor.undo.isRecording).toBe(false)
    editor.dispose()
  })
})
