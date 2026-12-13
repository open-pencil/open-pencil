import { afterEach, describe, expect, test } from 'bun:test'

import { createEditorWithRenderer, disposeFlattenEditors } from '#core-tests/helpers/flatten'

import { computeAllLayouts } from '@open-pencil/core/layout'
import { setInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

type Editor = Awaited<ReturnType<typeof createEditorWithRenderer>>['editor']

afterEach(disposeFlattenEditors)

const box = (node: Rect) =>
  [node.x, node.y, node.width, node.height].map((value) => Math.round(value * 1000) / 1000)

/**
 * A 40x40 square at 20,20 less a cutter over its right half, made from the canvas: the result is
 * the left half, 20x40.
 */
function subtraction(editor: Editor, parentId: string, cutterType: 'RECTANGLE' | 'FRAME') {
  const base = editor.graph.createNode('RECTANGLE', parentId, {
    x: 20,
    y: 20,
    width: 40,
    height: 40
  })
  const cutter = editor.graph.createNode(cutterType, parentId, {
    x: 40,
    y: 20,
    width: 40,
    height: 40
  })
  editor.select([base.id, cutter.id])
  editor.booleanOperationSelected('SUBTRACT')
  const boolean = getNodeOrThrow(editor.graph, expectDefined([...editor.state.selectedIds][0]))
  return { boolean, cutter }
}

describe('an edit to an operand refits its boolean to the result', () => {
  test("rounding the cutter's corners widens the result, and undo takes it back", async () => {
    const { editor } = await createEditorWithRenderer()
    const { boolean, cutter } = subtraction(editor, editor.state.currentPageId, 'RECTANGLE')
    const snapshot = () => box(getNodeOrThrow(editor.graph, boolean.id))
    expect(snapshot()).toEqual([20, 20, 20, 40])

    // The rounded corners leave the base's corners under them, up to the radius past the cut.
    editor.updateNodeWithUndo(cutter.id, { cornerRadius: 10 })
    expect(snapshot()).toEqual([20, 20, 30, 40])
    editor.undo.undo()
    expect(snapshot()).toEqual([20, 20, 20, 40])
    editor.undo.redo()
    expect(snapshot()).toEqual([20, 20, 30, 40])
  })

  test('moving a layer inside a frame operand refits the boolean past the frame', async () => {
    const { editor } = await createEditorWithRenderer()
    const { boolean, cutter } = subtraction(editor, editor.state.currentPageId, 'FRAME')
    const layer = editor.graph.createNode('RECTANGLE', cutter.id, { width: 40, height: 40 })
    editor.fitEnclosingGroups([cutter.id])
    const snapshot = () => box(getNodeOrThrow(editor.graph, boolean.id))
    expect(snapshot()).toEqual([20, 20, 20, 40])

    editor.updateNodeWithUndo(layer.id, { x: 10 })
    expect(snapshot()).toEqual([20, 20, 30, 40])
    editor.undo.undo()
    expect(snapshot()).toEqual([20, 20, 20, 40])
  })

  test('a previewed edit refits the boolean as it commits', async () => {
    const { editor } = await createEditorWithRenderer()
    const { boolean, cutter } = subtraction(editor, editor.state.currentPageId, 'RECTANGLE')
    const snapshot = () => box(getNodeOrThrow(editor.graph, boolean.id))

    const preview = editor.beginNodePreview()
    preview.update(cutter.id, { cornerRadius: 10 })
    preview.commit()
    expect(snapshot()).toEqual([20, 20, 30, 40])
    editor.undo.undo()
    expect(snapshot()).toEqual([20, 20, 20, 40])
  })
})

describe('a boolean in auto layout', () => {
  test('keeps the box auto layout gives it when it fills', async () => {
    const { editor } = await createEditorWithRenderer()
    const row = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      width: 300,
      height: 40,
      layoutMode: 'HORIZONTAL'
    })
    const boolean = editor.graph.createNode('BOOLEAN_OPERATION', row.id, {
      width: 60,
      height: 40,
      booleanOperation: 'SUBTRACT',
      layoutGrow: 1
    })
    editor.graph.createNode('RECTANGLE', boolean.id, { width: 40, height: 40 })
    const cutter = editor.graph.createNode('RECTANGLE', boolean.id, {
      x: 20,
      width: 40,
      height: 40
    })
    computeAllLayouts(editor.graph)
    const snapshot = () => box(getNodeOrThrow(editor.graph, boolean.id))
    const laidOut = snapshot()

    editor.updateNodeWithUndo(cutter.id, { cornerRadius: 10 })
    expect(snapshot()).toEqual(laidOut)
  })

  test('in a group it widens the group, and the layers beside it make room', async () => {
    const { editor } = await createEditorWithRenderer()
    const row = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      width: 300,
      height: 80,
      layoutMode: 'HORIZONTAL',
      itemSpacing: 10
    })
    const group = editor.graph.createNode('GROUP', row.id, { width: 1, height: 1 })
    const { cutter } = subtraction(editor, group.id, 'RECTANGLE')
    const beside = editor.graph.createNode('RECTANGLE', row.id, { width: 10, height: 10 })
    computeAllLayouts(editor.graph)
    const besideX = () => getNodeOrThrow(editor.graph, beside.id).x
    const start = besideX()
    expect(getNodeOrThrow(editor.graph, group.id).width).toBe(20)

    editor.updateNodeWithUndo(cutter.id, { cornerRadius: 10 })
    expect(getNodeOrThrow(editor.graph, group.id).width).toBeCloseTo(30)
    expect(besideX()).toBeCloseTo(start + 10)
    editor.undo.undo()
    expect(besideX()).toBe(start)
  })
})

describe('a frame operand resized', () => {
  test('by a preset refits the boolean holding it', async () => {
    const { editor } = await createEditorWithRenderer()
    const { boolean, cutter } = subtraction(editor, editor.state.currentPageId, 'FRAME')
    // Pinned right, the layer moves 20 right as the frame widens to 60: the cut starts at 60.
    editor.graph.createNode('RECTANGLE', cutter.id, {
      width: 40,
      height: 40,
      horizontalConstraint: 'MAX'
    })
    editor.fitEnclosingGroups([cutter.id])
    const snapshot = () => box(getNodeOrThrow(editor.graph, boolean.id))
    expect(snapshot()).toEqual([20, 20, 20, 40])

    editor.resizeFrameToPreset(cutter.id, { name: 'Wide', width: 60, height: 40 })
    expect(snapshot()).toEqual([20, 20, 40, 40])
    editor.undo.undo()
    expect(snapshot()).toEqual([20, 20, 20, 40])
  })
})

describe('an instance at another size than its component', () => {
  /**
   * A 200x100 component holding the subtraction, its base stretching across it and its cutter
   * pinned right: at 260 wide the base spans 20 to 120 and the cutter 100 to 140, so the result
   * is 80 wide where its operands span 120.
   */
  function stretchedSubtraction(editor: Editor) {
    const page = editor.state.currentPageId
    const component = editor.graph.createNode('COMPONENT', page, { width: 200, height: 100 })
    const { boolean } = subtraction(editor, component.id, 'RECTANGLE')
    const [base, cutter] = editor.graph.getChildren(boolean.id)
    editor.graph.updateNode(expectDefined(base).id, { horizontalConstraint: 'STRETCH' })
    editor.graph.updateNode(expectDefined(cutter).id, { horizontalConstraint: 'MAX' })
    return component
  }

  const copiedBoolean = (editor: Editor, instanceId: string) =>
    box(expectDefined(editor.graph.getChildren(instanceId)[0]))

  test('takes the result box when created at that size', async () => {
    const { editor } = await createEditorWithRenderer()
    const component = stretchedSubtraction(editor)
    const instance = expectDefined(
      editor.graph.createInstance(component.id, editor.state.currentPageId, { width: 260 })
    )
    expect(copiedBoolean(editor, instance.id)).toEqual([20, 20, 80, 40])
  })

  test('keeps the result box when its component changes', async () => {
    const { editor } = await createEditorWithRenderer()
    const component = stretchedSubtraction(editor)
    const instance = expectDefined(
      editor.graph.createInstance(component.id, editor.state.currentPageId, { width: 260 })
    )
    // Its own width, as resizing it records, so the sync keeps it.
    setInstanceOverride(instance.instanceOverrides, instance.id, instance.id, 'width')

    editor.graph.updateNode(component.id, { opacity: 0.5 })
    editor.graph.syncInstances(component.id)
    expect(copiedBoolean(editor, instance.id)).toEqual([20, 20, 80, 40])
  })
})
