import { afterEach, describe, expect, test } from 'bun:test'

import { createEditorWithRenderer, disposeFlattenEditors } from '#core-tests/helpers/flatten'
import { measuredVectorSubtraction } from '#core-tests/helpers/vector-boolean'

import { computeAllLayouts } from '@open-pencil/core/layout'
import type { SceneNode } from '@open-pencil/scene-graph'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import {
  collectResizeDescendants,
  computeConstrainedResizeChanges
} from '@open-pencil/scene-graph/resize'
import { slideRows } from '@open-pencil/scene-graph/slides'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

import { booleanResultBounds } from '#core/canvas/boolean'
import { createDocumentGraph } from '#core/editor/document-settings'

type Editor = Awaited<ReturnType<typeof createEditorWithRenderer>>['editor']

afterEach(disposeFlattenEditors)

const box = (node: Rect) =>
  [node.x, node.y, node.width, node.height].map((value) => Math.round(value * 1000) / 1000)

function subtraction(editor: Editor, parentId: string) {
  const stretch = { horizontalConstraint: 'STRETCH', verticalConstraint: 'STRETCH' } as const
  const base = editor.graph.createNode('RECTANGLE', parentId, {
    x: 20,
    y: 20,
    width: 40,
    height: 35,
    ...stretch
  })
  const cutter = editor.graph.createNode('ELLIPSE', parentId, {
    x: 45,
    y: 40,
    width: 30,
    height: 30,
    ...stretch
  })
  editor.select([base.id, cutter.id])
  editor.booleanOperationSelected('SUBTRACT')
  return getNodeOrThrow(editor.graph, expectDefined([...editor.state.selectedIds][0]))
}

function dragResize(
  editor: Editor,
  id: string,
  width: number,
  height: number,
  layOut?: () => void
) {
  const graph = editor.graph
  const { x, y, width: startWidth, height: startHeight } = getNodeOrThrow(graph, id)
  const origRect = { x, y, width: startWidth, height: startHeight }
  const origChildren = collectResizeDescendants(graph, id) ?? new Map()
  const place = (
    size: Pick<Rect, 'width' | 'height'>,
    write: (id: string, changes: Partial<SceneNode>) => void
  ) => {
    write(id, size)
    for (const [childId, changes] of computeConstrainedResizeChanges(
      graph,
      id,
      origRect,
      size,
      origChildren
    )) {
      write(childId, changes)
    }
  }
  place({ width: (width + startWidth) / 2, height }, (target, changes) =>
    graph.updateNodePreview(target, changes)
  )
  layOut?.()
  place({ width, height }, (target, changes) => graph.updateNode(target, changes))
  layOut?.()
  editor.commitGroupResize(id, origRect, origChildren)
}

function fillingRow(editor: Editor, frameId: string, type: 'BOOLEAN_OPERATION' | 'GROUP') {
  const row = editor.graph.createNode('FRAME', frameId, {
    width: 400,
    height: 60,
    layoutMode: 'HORIZONTAL',
    itemSpacing: 10,
    horizontalConstraint: 'STRETCH'
  })
  editor.graph.createNode('RECTANGLE', row.id, { width: 20, height: 60 })
  const filling = editor.graph.createNode(type, row.id, {
    x: 30,
    width: 340,
    height: 60,
    layoutGrow: 1
  })
  editor.graph.createNode('RECTANGLE', row.id, { x: 380, width: 20, height: 60 })
  return filling
}

describe('resizing in the editor refits a boolean to its result', () => {
  test('a handle drag, its undo and redo, and a drag back', async () => {
    const { editor } = await createEditorWithRenderer()
    const frame = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      width: 200,
      height: 150
    })
    const boolean = subtraction(editor, frame.id)
    const snapshot = () => box(getNodeOrThrow(editor.graph, boolean.id))
    const start = snapshot()
    dragResize(editor, frame.id, 260, 190)
    expect(snapshot()).toEqual([20, 20, 100, 75])
    editor.undo.undo()
    expect(snapshot()).toEqual(start)
    editor.undo.redo()
    expect(snapshot()).toEqual([20, 20, 100, 75])
    dragResize(editor, frame.id, 200, 150)
    expect(snapshot()).toEqual(start)
  })

  test('a handle drag leaves a boolean the resize did not move, as a frame preset does', async () => {
    const { editor } = await createEditorWithRenderer()
    const frame = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      width: 400,
      height: 200
    })
    const row = editor.graph.createNode('FRAME', frame.id, {
      width: 400,
      height: 60,
      layoutMode: 'HORIZONTAL',
      itemSpacing: 10,
      horizontalConstraint: 'STRETCH'
    })
    editor.graph.createNode('RECTANGLE', row.id, { width: 20, height: 60 })
    const savedWithOperandBox = editor.graph.createNode('BOOLEAN_OPERATION', row.id, {
      x: 30,
      width: 60,
      height: 60,
      booleanOperation: 'SUBTRACT'
    })
    editor.graph.createNode('RECTANGLE', savedWithOperandBox.id, { width: 60, height: 60 })
    editor.graph.createNode('RECTANGLE', savedWithOperandBox.id, { x: 30, width: 30, height: 60 })
    editor.graph.createNode('RECTANGLE', row.id, { x: 100, width: 20, height: 60 })
    dragResize(editor, frame.id, 440, 200)
    expect(box(getNodeOrThrow(editor.graph, savedWithOperandBox.id))).toEqual([30, 0, 60, 60])
  })

  test('a handle drag leaves a boolean that auto layout sizes to the layout', async () => {
    const { editor } = await createEditorWithRenderer()
    const frame = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      width: 400,
      height: 200
    })
    const row = editor.graph.createNode('FRAME', frame.id, {
      width: 400,
      height: 60,
      layoutMode: 'HORIZONTAL',
      itemSpacing: 10,
      horizontalConstraint: 'STRETCH'
    })
    editor.graph.createNode('RECTANGLE', row.id, { width: 20, height: 60 })
    const filling = editor.graph.createNode('BOOLEAN_OPERATION', row.id, {
      x: 30,
      width: 340,
      height: 60,
      layoutGrow: 1,
      booleanOperation: 'SUBTRACT'
    })
    editor.graph.createNode('RECTANGLE', filling.id, { width: 340, height: 60 })
    editor.graph.createNode('RECTANGLE', filling.id, { x: 170, width: 170, height: 60 })
    editor.graph.createNode('RECTANGLE', row.id, { x: 380, width: 20, height: 60 })
    dragResize(editor, frame.id, 440, 200, () => computeAllLayouts(editor.graph, frame.id))
    expect(box(getNodeOrThrow(editor.graph, filling.id))).toEqual([30, 0, 380, 60])
  })

  test('a handle drag leaves a filling boolean whose operand is a boolean', async () => {
    const { editor } = await createEditorWithRenderer()
    const frame = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      width: 400,
      height: 200
    })
    const filling = fillingRow(editor, frame.id, 'BOOLEAN_OPERATION')
    const inner = editor.graph.createNode('BOOLEAN_OPERATION', filling.id, {
      width: 60,
      height: 60
    })
    editor.graph.createNode('RECTANGLE', inner.id, { width: 60, height: 60 })
    dragResize(editor, frame.id, 440, 200, () => computeAllLayouts(editor.graph, frame.id))
    expect(box(getNodeOrThrow(editor.graph, filling.id))).toEqual([30, 0, 380, 60])
  })

  test('a frame preset leaves a filling boolean whose operand is a boolean', async () => {
    const { editor } = await createEditorWithRenderer()
    const frameId = editor.createFrameFromPreset({ name: 'Small', width: 400, height: 200 })
    const filling = fillingRow(editor, frameId, 'BOOLEAN_OPERATION')
    const inner = editor.graph.createNode('BOOLEAN_OPERATION', filling.id, {
      width: 60,
      height: 60
    })
    editor.graph.createNode('RECTANGLE', inner.id, { width: 60, height: 60 })
    editor.resizeFrameToPreset(frameId, { name: 'Large', width: 440, height: 200 })
    expect(box(getNodeOrThrow(editor.graph, filling.id))).toEqual([30, 0, 380, 60])
  })

  test('a handle drag leaves a filling group holding a boolean', async () => {
    const { editor } = await createEditorWithRenderer()
    const frame = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      width: 400,
      height: 200
    })
    const filling = fillingRow(editor, frame.id, 'GROUP')
    const savedWithOperandBox = editor.graph.createNode('BOOLEAN_OPERATION', filling.id, {
      width: 340,
      height: 60,
      booleanOperation: 'SUBTRACT'
    })
    editor.graph.createNode('RECTANGLE', savedWithOperandBox.id, { width: 340, height: 60 })
    editor.graph.createNode('RECTANGLE', savedWithOperandBox.id, { x: 170, width: 170, height: 60 })
    dragResize(editor, frame.id, 440, 200, () => computeAllLayouts(editor.graph, frame.id))
    expect(box(getNodeOrThrow(editor.graph, filling.id))).toEqual([30, 0, 380, 60])
  })

  test('a group dragged inside another group, which undo puts back too', async () => {
    const { editor, renderer } = await createEditorWithRenderer()
    const pageId = editor.state.currentPageId
    const boolean = subtraction(editor, pageId)
    editor.select([boolean.id])
    editor.groupSelected()
    const inner = getNodeOrThrow(editor.graph, expectDefined(boolean.parentId ?? undefined))
    const other = editor.graph.createNode('RECTANGLE', pageId, {
      x: 200,
      y: 0,
      width: 10,
      height: 10
    })
    editor.select([inner.id, other.id])
    editor.groupSelected()
    const outer = getNodeOrThrow(editor.graph, expectDefined(inner.parentId ?? undefined))
    const layers = [boolean.id, inner.id, outer.id]
    const snapshot = () => layers.map((id) => box(getNodeOrThrow(editor.graph, id)))
    const start = snapshot()
    dragResize(editor, inner.id, 100, 75)
    const result = booleanResultBounds(
      renderer,
      editor.graph
    )(getNodeOrThrow(editor.graph, boolean.id))
    expect(result && box(result)).toEqual([0, 0, 100, 75])
    expect(snapshot()).toEqual([
      [0, 0, 100, 75],
      [0, 20, 100, 75],
      [20, 0, 190, 95]
    ])
    editor.undo.undo()
    expect(snapshot()).toEqual(start)
  })

  test('a frame preset leaves the booleans it did not touch, an empty one included', async () => {
    const { editor } = await createEditorWithRenderer()
    const frameId = editor.createFrameFromPreset({ name: 'Small', width: 200, height: 150 })
    const savedWithOperandBox = editor.graph.createNode('BOOLEAN_OPERATION', frameId, {
      x: 30,
      y: 30,
      width: 60,
      height: 60,
      booleanOperation: 'SUBTRACT'
    })
    editor.graph.createNode('RECTANGLE', savedWithOperandBox.id, { width: 60, height: 60 })
    editor.graph.createNode('RECTANGLE', savedWithOperandBox.id, { x: 30, width: 30, height: 60 })
    const empty = editor.graph.createNode('BOOLEAN_OPERATION', frameId, {
      x: 120,
      y: 20,
      width: 40,
      height: 40,
      fillGeometry: [{ windingRule: 'NONZERO', commandsBlob: new Uint8Array([0]) }]
    })
    editor.resizeFrameToPreset(frameId, { name: 'Large', width: 260, height: 190 })
    const emptyNode = getNodeOrThrow(editor.graph, empty.id)
    expect([
      box(getNodeOrThrow(editor.graph, savedWithOperandBox.id)),
      box(emptyNode),
      emptyNode.fillGeometry.length
    ]).toEqual([[30, 30, 60, 60], [120, 20, 40, 40], 1])
  })

  test('a frame preset, with undo and redo', async () => {
    const { editor } = await createEditorWithRenderer()
    const frameId = editor.createFrameFromPreset({ name: 'Small', width: 200, height: 150 })
    const boolean = subtraction(editor, frameId)
    const snapshot = () => box(getNodeOrThrow(editor.graph, boolean.id))
    const start = snapshot()
    editor.resizeFrameToPreset(frameId, { name: 'Large', width: 260, height: 190 })
    expect(snapshot()).toEqual([20, 20, 100, 75])
    editor.undo.undo()
    expect(snapshot()).toEqual(start)
    editor.undo.redo()
    expect(snapshot()).toEqual([20, 20, 100, 75])
  })

  test('a slide resized keeping its content, with undo', async () => {
    const { editor } = await createEditorWithRenderer()
    editor.replaceGraph(createDocumentGraph('slides', 'light'))
    const slide = expectDefined(slideRows(editor.graph, editor.state.currentPageId)[0]?.[0])
    const boolean = subtraction(editor, slide.id)
    const snapshot = () => box(getNodeOrThrow(editor.graph, boolean.id))
    const start = snapshot()
    editor.setSlideSize([slide.id], { width: 1980, height: 1120 }, 'constraints')
    expect(snapshot()).toEqual([20, 20, 100, 75])
    editor.undo.undo()
    expect(snapshot()).toEqual(start)
  })

  test('vector operands the renderer drew before are measured at their new size', async () => {
    const drag = await createEditorWithRenderer()
    const frame = drag.editor.graph.createNode('FRAME', drag.editor.state.currentPageId, {
      width: 200,
      height: 150
    })
    const dragged = measuredVectorSubtraction(drag.editor.graph, drag.renderer, frame.id)
    dragResize(drag.editor, frame.id, 260, 150)

    const preset = await createEditorWithRenderer()
    const presetFrameId = preset.editor.createFrameFromPreset({
      name: 'Small',
      width: 200,
      height: 150
    })
    const presetBoolean = measuredVectorSubtraction(
      preset.editor.graph,
      preset.renderer,
      presetFrameId
    )
    preset.editor.resizeFrameToPreset(presetFrameId, { name: 'Wide', width: 260, height: 150 })

    const deck = await createEditorWithRenderer()
    deck.editor.replaceGraph(createDocumentGraph('slides', 'light'))
    const slide = expectDefined(
      slideRows(deck.editor.graph, deck.editor.state.currentPageId)[0]?.[0]
    )
    const slideBoolean = measuredVectorSubtraction(deck.editor.graph, deck.renderer, slide.id)
    deck.editor.setSlideSize([slide.id], { width: 1980, height: 1080 }, 'constraints')

    expect([
      box(getNodeOrThrow(drag.editor.graph, dragged.id)),
      box(getNodeOrThrow(preset.editor.graph, presetBoolean.id)),
      box(getNodeOrThrow(deck.editor.graph, slideBoolean.id))
    ]).toEqual([
      [20, 20, 100, 40],
      [20, 20, 100, 40],
      [20, 20, 100, 40]
    ])
  })
})
