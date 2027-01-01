import { expect, test } from 'bun:test'

import type { Editor } from '@open-pencil/core'
import { boundEndpoint, createConnector, freeEndpoint } from '@open-pencil/scene-graph/connectors'
import { createShapeWithText, generatedFrameText } from '@open-pencil/scene-graph/generated'
import { openTestEditor } from '@open-pencil/test-support/editor'

import {
  handleConnectorDrawMove,
  refreshConnectorDrag,
  startConnectorDraw
} from '#vue/shared/input/connector/draw'
import { quickAddCursor, tryStartQuickAdd } from '#vue/shared/input/connector/quick-add'
import type { DragState } from '#vue/shared/input/types'

let editor: Editor

function square() {
  editor = openTestEditor()
  const page = editor.state.currentPageId
  const target = editor.graph.createNode('RECTANGLE', page, { width: 200, height: 200 })
  return { page, target }
}

/** A key event as the window reports it: the key, and the modifiers held once it changed. */
const keyEvent = (key: string, held: { shiftKey?: boolean; metaKey?: boolean }) => ({
  key,
  shiftKey: false,
  metaKey: false,
  ctrlKey: false,
  ...held
})

test('Shift pressed after the last move attaches a dragged end to the centre at once', () => {
  const { page, target } = square()
  const source = editor.graph.createNode('RECTANGLE', page, { x: -300, width: 50, height: 50 })
  const connector = createConnector(editor.graph, page, {
    start: boundEndpoint(source.id),
    end: freeEndpoint(-100, -100)
  })
  editor.connectorEndpointBegin(connector.id, 'connectorEnd')
  const drag: DragState = {
    type: 'connector-end',
    commit: () => editor.connectorEndpointCommit(),
    cancel: () => editor.connectorEndpointCancel()
  }
  const pointer = { cx: 60, cy: 40, sx: 60, sy: 40 }
  editor.connectorEndpointDrag(pointer.cx, pointer.cy)
  expect(editor.state.connectorTarget?.magnet).toBe('TOP')
  refreshConnectorDrag(drag, pointer, keyEvent('Shift', { shiftKey: true }), editor)
  expect(editor.state.connectorTarget).toEqual({ nodeId: target.id, magnet: 'CENTER' })
  // Letting go before the release attaches by the side again.
  refreshConnectorDrag(drag, pointer, keyEvent('Shift', {}), editor)
  editor.connectorEndpointCommit()
  expect(editor.graph.getNode(connector.id)?.connectorEnd?.magnet).toBe('TOP')
})

test('⌘ pressed after the last move pins a drawn end where the pointer is', () => {
  const { target } = square()
  editor.setTool('CONNECTOR')
  const drags: DragState[] = []
  startConnectorDraw(-300, 100, -300, 100, editor, (d) => drags.push(d), {})
  const [drag] = drags
  if (drag?.type !== 'connector-draw') throw new Error('Expected a connector draw')
  const pointer = { cx: 60, cy: 40, sx: 60, sy: 40 }
  refreshConnectorDrag(drag, pointer, keyEvent('Meta', { metaKey: true }), editor)
  drag.commit()
  const connector = [...editor.graph.getAllNodes()].find((node) => node.type === 'CONNECTOR')
  expect(connector?.connectorEnd).toEqual({
    nodeId: target.id,
    magnet: 'NONE',
    position: { x: 60, y: 40 }
  })
})

test('design documents neither show quick-add cursors nor start quick-add handles', () => {
  const { target } = square()
  editor.select([target.id])
  const drags: DragState[] = []
  expect(quickAddCursor(editor, 220, 100)).toBeNull()
  expect(tryStartQuickAdd(editor, 220, 100, (drag) => drags.push(drag))).toBe(false)
  expect(drags).toHaveLength(0)
})

test('clicking the right quick-add handle on a board creates a connected copy', () => {
  const { target } = square()
  editor.setDocumentKind('board')
  editor.select([target.id])
  expect(quickAddCursor(editor, 220, 100)).toBe('pointer')
  const drags: DragState[] = []
  expect(tryStartQuickAdd(editor, 220, 100, (drag) => drags.push(drag))).toBe(true)
  const [drag] = drags
  if (drag?.type !== 'connector-draw') throw new Error('Expected a quick-add drag')
  drag.commit()
  const nodes = [...editor.graph.getAllNodes()]
  expect(
    nodes.filter(
      (node) => node.type === 'RECTANGLE' && node.parentId === editor.state.currentPageId
    )
  ).toHaveLength(2)
  expect(nodes.filter((node) => node.type === 'CONNECTOR')).toHaveLength(1)
})

test('dragging a quick-add handle joins the shape to another layer', () => {
  const { page, target } = square()
  editor.setDocumentKind('board')
  // Another layer covers the selected edge but leaves its handle visible.
  editor.graph.createNode('RECTANGLE', page, { x: 185, y: 50, width: 30, height: 100 })
  const other = editor.graph.createNode('RECTANGLE', page, { x: 400, width: 200, height: 200 })
  editor.select([target.id])
  const drags: DragState[] = []
  expect(tryStartQuickAdd(editor, 220, 100, (drag) => drags.push(drag))).toBe(true)
  const [drag] = drags
  if (drag?.type !== 'connector-draw') throw new Error('Expected a connector draw')
  handleConnectorDrawMove(drag, 500, 100, 500, 100, editor, {})
  drag.commit()
  const connector = [...editor.graph.getAllNodes()].find((node) => node.type === 'CONNECTOR')
  expect(connector?.connectorStart).toMatchObject({ nodeId: target.id, magnet: 'RIGHT' })
  expect(connector?.connectorEnd?.nodeId).toBe(other.id)
  editor.undoAction()
  expect(editor.graph.getNode(connector?.id ?? '')).toBeUndefined()
})

test('dragging a rotated quick-add handle starts on the selected shape', () => {
  const { page, target } = square()
  editor.setDocumentKind('board')
  editor.graph.updateNode(target.id, { rotation: 90 })
  const other = editor.graph.createNode('RECTANGLE', page, {
    x: 0,
    y: 400,
    width: 200,
    height: 200
  })
  editor.select([target.id])
  const drags: DragState[] = []
  expect(tryStartQuickAdd(editor, 100, 220, (drag) => drags.push(drag))).toBe(true)
  const [drag] = drags
  if (drag?.type !== 'connector-draw') throw new Error('Expected a connector draw')
  handleConnectorDrawMove(drag, 100, 450, 100, 450, editor, {})
  drag.commit()
  const connector = [...editor.graph.getAllNodes()].find((node) => node.type === 'CONNECTOR')
  expect(connector?.connectorStart).toMatchObject({ nodeId: target.id, magnet: 'BOTTOM' })
  expect(connector?.connectorEnd?.nodeId).toBe(other.id)
})

test('dragging a nested quick-add handle joins its shape to another layer', () => {
  editor = openTestEditor()
  editor.setDocumentKind('board')
  const page = editor.state.currentPageId
  const frame = editor.graph.createNode('FRAME', page, { x: 100, y: 100, width: 200, height: 200 })
  const target = editor.graph.createNode('RECTANGLE', frame.id, {
    x: 20,
    y: 30,
    width: 80,
    height: 60
  })
  const other = editor.graph.createNode('RECTANGLE', page, {
    x: 400,
    y: 130,
    width: 80,
    height: 60
  })
  editor.select([target.id])
  const drags: DragState[] = []
  expect(tryStartQuickAdd(editor, 220, 160, (drag) => drags.push(drag))).toBe(true)
  const [drag] = drags
  if (drag?.type !== 'connector-draw') throw new Error('Expected a connector draw')
  handleConnectorDrawMove(drag, 440, 160, 440, 160, editor, {})
  drag.commit()
  const connector = [...editor.graph.getAllNodes()].find((node) => node.type === 'CONNECTOR')
  expect(connector?.connectorStart?.nodeId).toBe(target.id)
  expect(connector?.connectorEnd?.nodeId).toBe(other.id)
})

test('a clicked handle opens the new label for typing', () => {
  editor = openTestEditor()
  editor.setDocumentKind('board')
  const shape = createShapeWithText(editor.graph, editor.state.currentPageId, {}, { text: 'Start' })
  editor.select([shape.id])
  const drags: DragState[] = []
  tryStartQuickAdd(editor, shape.width + 20, shape.height / 2, (drag) => drags.push(drag))
  const [drag] = drags
  if (drag?.type !== 'connector-draw') throw new Error('Expected a quick-add drag')
  drag.commit()
  const [addedId] = editor.state.selectedIds
  const added = editor.graph.getNode(addedId)
  expect(addedId).not.toBe(shape.id)
  expect(editor.state.editingTextId).toBe(
    (added && generatedFrameText(editor.graph, added)?.id) ?? null
  )
})

test("an open gradient's handles take the place of the quick-add handles", () => {
  const { target } = square()
  editor.setDocumentKind('board')
  editor.graph.updateNode(target.id, {
    fills: [
      {
        type: 'GRADIENT_LINEAR',
        color: { r: 0, g: 0, b: 0, a: 1 },
        opacity: 1,
        visible: true,
        gradientStops: [
          { position: 0, color: { r: 0, g: 0, b: 0, a: 1 } },
          { position: 1, color: { r: 1, g: 1, b: 1, a: 1 } }
        ],
        gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
      }
    ]
  })
  editor.select([target.id])
  expect(quickAddCursor(editor, 220, 100)).toBe('pointer')
  editor.state.gradientEdit = { nodeId: target.id, paint: 'fills', index: 0, stop: 0 }
  expect(quickAddCursor(editor, 220, 100)).toBeNull()
})
