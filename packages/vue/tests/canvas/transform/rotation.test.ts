import { describe, expect, test } from 'bun:test'

import type { Editor } from '@open-pencil/core'
import type { SceneNode } from '@open-pencil/scene-graph'
import { openTestEditor } from '@open-pencil/test-support/editor'

import {
  cancelRotationDrag,
  commitRotationDrag,
  handleSelectionRotateMove,
  tryStartRotation
} from '#vue/canvas/transform/rotation'
import { selectionBox } from '#vue/shared/input/resize/selection'
import type { DragRotate, DragRotateSelection, DragState } from '#vue/shared/input/types'

let editor: Editor

function place(node: SceneNode | undefined) {
  if (!node) throw new Error('missing layer')
  return {
    x: Math.round(node.x * 1000) / 1000,
    y: Math.round(node.y * 1000) / 1000,
    rotation: Math.round(node.rotation * 1000) / 1000
  }
}

/** Two 50×50 squares at (0,0) and (100,100), both selected: bounds (0,0)…(150,150). */
function setup() {
  editor = openTestEditor()
  const page = editor.state.currentPageId
  const a = editor.graph.createNode('RECTANGLE', page, { x: 0, y: 0, width: 50, height: 50 })
  const b = editor.graph.createNode('RECTANGLE', page, { x: 100, y: 100, width: 50, height: 50 })
  editor.select([a.id, b.id])
  return { a: a.id, b: b.id }
}

/** Presses the bounds' rotation handle, 24 screen pixels above the top edge's middle. */
function press(cx: number, cy: number) {
  const started: { drag: DragState | null } = { drag: null }
  const hit = tryStartRotation(
    editor,
    (d) => {
      started.drag = d
    },
    cx,
    cy
  )
  return { hit, drag: started.drag }
}

function grabHandle(): DragRotateSelection {
  const { hit, drag } = press(75, -24)
  expect(hit).toBe(true)
  if (drag?.type !== 'rotate-selection') throw new Error('expected a selection rotation')
  return drag
}

describe('rotating a multi-selection', () => {
  test('turns every layer about the bounds’ center', () => {
    const { a, b } = setup()
    const drag = grabHandle()
    // From straight above the center (75, 75) to straight right of it: a quarter turn.
    handleSelectionRotateMove(editor, drag, 175, 75, false)
    expect(place(editor.graph.getNode(a))).toEqual({ x: 100, y: 0, rotation: 90 })
    expect(place(editor.graph.getNode(b))).toEqual({ x: 0, y: 100, rotation: 90 })

    commitRotationDrag(editor, drag)
    expect(place(editor.graph.getNode(b))).toEqual({ x: 0, y: 100, rotation: 90 })
  })

  test('the box stays upright around the turning layers, as Figma draws it', () => {
    setup()
    const drag = grabHandle()
    // An eighth turn: each square's center swings to (75, 75 ∓ 50√2) and its corners reach
    // 25√2 beyond it on every side.
    const radians = (-45 * Math.PI) / 180
    handleSelectionRotateMove(
      editor,
      drag,
      75 + 100 * Math.cos(radians),
      75 + 100 * Math.sin(radians),
      false
    )
    const half = 25 * Math.SQRT2
    const reach = 50 * Math.SQRT2 + half
    const box = selectionBox(editor)
    if (!box) throw new Error('expected a selection box')
    expect(box.x).toBeCloseTo(75 - half, 6)
    expect(box.y).toBeCloseTo(75 - reach, 6)
    expect(box.width).toBeCloseTo(2 * half, 6)
    expect(box.height).toBeCloseTo(2 * reach, 6)
  })

  test('one undo puts every layer back', () => {
    const { a, b } = setup()
    const drag = grabHandle()
    handleSelectionRotateMove(editor, drag, 175, 75, false)
    commitRotationDrag(editor, drag)

    editor.undo.undo()
    expect(place(editor.graph.getNode(a))).toEqual({ x: 0, y: 0, rotation: 0 })
    expect(place(editor.graph.getNode(b))).toEqual({ x: 100, y: 100, rotation: 0 })
  })

  test('Shift snaps the turn to 15° steps', () => {
    const { a } = setup()
    const drag = grabHandle()
    // 50° clockwise from straight up snaps to 45°.
    const radians = ((-90 + 50) * Math.PI) / 180
    handleSelectionRotateMove(
      editor,
      drag,
      75 + 100 * Math.cos(radians),
      75 + 100 * Math.sin(radians),
      true
    )
    expect(place(editor.graph.getNode(a)).rotation).toBe(45)
  })

  test('cancelling puts every layer back', () => {
    const { a, b } = setup()
    const drag = grabHandle()
    handleSelectionRotateMove(editor, drag, 175, 75, false)
    cancelRotationDrag(editor, drag)
    expect(place(editor.graph.getNode(a))).toEqual({ x: 0, y: 0, rotation: 0 })
    expect(place(editor.graph.getNode(b))).toEqual({ x: 100, y: 100, rotation: 0 })
  })

  test('moving the pointer only repaints, so panels and tiles do not rebuild every move', () => {
    setup()
    const drag = grabHandle()
    const sceneVersion = editor.state.sceneVersion
    for (let step = 0; step < 10; step++) {
      handleSelectionRotateMove(editor, drag, 175, 75 + step, false)
    }
    expect(editor.state.sceneVersion).toBe(sceneVersion)
    cancelRotationDrag(editor, drag)
  })

  test('a press away from the handles starts no rotation', () => {
    setup()
    expect(press(75, 75).hit).toBe(false)
  })
})

describe('rotating auto layout children together', () => {
  test('the layout places them while they turn as it does once they are turned', () => {
    editor = openTestEditor()
    const page = editor.state.currentPageId
    const frame = editor.graph.createNode('FRAME', page, {
      x: 100,
      y: 100,
      width: 190,
      height: 120,
      layoutMode: 'HORIZONTAL',
      itemSpacing: 20,
      paddingLeft: 20,
      paddingTop: 20
    })
    const a = editor.graph.createNode('RECTANGLE', frame.id, { width: 100, height: 50 })
    const b = editor.graph.createNode('RECTANGLE', frame.id, { width: 50, height: 100 })
    editor.runLayoutForNode(frame.id)
    editor.select([a.id, b.id])
    const box = selectionBox(editor)
    if (!box) throw new Error('expected a selection box')
    const { drag } = press(box.x + box.width / 2, box.y - 24)
    if (drag?.type !== 'rotate-selection') throw new Error('expected a selection rotation')
    // A quarter turn about the box's center.
    handleSelectionRotateMove(
      editor,
      drag,
      box.x + box.width / 2 + 100,
      box.y + box.height / 2,
      false
    )
    const during = [place(editor.graph.getNode(a.id)), place(editor.graph.getNode(b.id))]
    commitRotationDrag(editor, drag)
    expect([place(editor.graph.getNode(a.id)), place(editor.graph.getNode(b.id))]).toEqual(during)
    expect(during.map((layer) => layer.rotation)).toEqual([90, 90])
  })

  test('the auto layout around their parent follows them while they turn', () => {
    editor = openTestEditor()
    const outer = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      x: 100,
      y: 100,
      width: 1,
      height: 1,
      layoutMode: 'VERTICAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG'
    })
    const column = editor.graph.createNode('FRAME', outer.id, {
      width: 1,
      height: 1,
      layoutMode: 'VERTICAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG'
    })
    const a = editor.graph.createNode('RECTANGLE', column.id, { width: 100, height: 20 })
    const b = editor.graph.createNode('RECTANGLE', column.id, { width: 100, height: 30 })
    editor.runLayoutForNode(column.id)
    const size = (id: string) => {
      const node = editor.graph.getNode(id)
      return { width: node?.width, height: node?.height }
    }

    const { drag } = quarterTurnPreviewOfSelection([a.id, b.id])
    const during = [size(column.id), size(outer.id)]
    commitRotationDrag(editor, drag)
    expect(during[1]).toEqual(during[0])
    expect([size(column.id), size(outer.id)]).toEqual(during)
  })
})

function quarterTurnPreviewOfSelection(ids: string[]) {
  editor.select(ids)
  const box = selectionBox(editor)
  if (!box) {
    throw new Error('expected a selection box')
  }
  const handle = { x: box.x + box.width / 2, y: box.y - 24 }
  const { drag } = press(handle.x, handle.y)
  if (drag?.type !== 'rotate-selection') {
    throw new Error('expected a selection rotation')
  }
  handleSelectionRotateMove(editor, drag, handle.x + 100, box.y + box.height / 2, false)
  return { drag, handle }
}

function quarterTurnOfSelection(ids: string[]) {
  commitRotationDrag(editor, quarterTurnPreviewOfSelection(ids).drag)
}

function quarterTurnOfLayer(nodeId: string) {
  const drag: DragRotate = {
    type: 'rotate',
    nodeId,
    centerX: 0,
    centerY: 0,
    startAngle: 0,
    origRotation: 0,
    rotationDirection: 1
  }
  editor.setRotationPreview({ nodeId, angle: 90 })
  commitRotationDrag(editor, drag)
}

function stretchedBars(heights = [20, 30]) {
  editor = openTestEditor()
  const column = editor.graph.createNode('FRAME', editor.state.currentPageId, {
    x: 100,
    y: 100,
    width: 100,
    height: 1,
    layoutMode: 'VERTICAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'FIXED'
  })
  const bars = heights.map((height) =>
    editor.graph.createNode('RECTANGLE', column.id, {
      width: 100,
      height,
      layoutAlignSelf: 'STRETCH'
    })
  )
  editor.runLayoutForNode(column.id)
  const ids = [column.id, ...bars.map((bar) => bar.id)]
  const boxes = () =>
    ids.map((id) => {
      const node = editor.graph.getNode(id)
      return { ...place(node), width: node?.width, height: node?.height }
    })
  return { barIds: bars.map((bar) => bar.id), boxes }
}

describe('undoing a turn of stretched auto layout children', () => {
  test('puts back the size the column stretched a multi-selection to', () => {
    const { barIds, boxes } = stretchedBars()
    const before = boxes()
    quarterTurnOfSelection(barIds)
    const turned = boxes()
    expect(turned.slice(1).map((layer) => layer.height)).toEqual([100, 100])

    editor.undoAction()
    expect(boxes()).toEqual(before)

    editor.redoAction()
    expect(boxes()).toEqual(turned)
  })

  test('puts back the size the column stretched one layer to', () => {
    const { barIds, boxes } = stretchedBars()
    const before = boxes()
    quarterTurnOfLayer(barIds[0])
    const turned = boxes()
    expect(turned[1].height).toBe(100)

    editor.undoAction()
    expect(boxes()).toEqual(before)

    editor.redoAction()
    expect(boxes()).toEqual(turned)
  })
})

describe('a turn of stretched auto layout children that does not land', () => {
  test('cancelling puts back the layers, their column and the unselected sibling', () => {
    const { barIds, boxes } = stretchedBars([20, 30, 40])
    const before = boxes()
    const { drag } = quarterTurnPreviewOfSelection(barIds.slice(0, 2))
    expect(boxes()).not.toEqual(before)

    cancelRotationDrag(editor, drag)
    expect(boxes()).toEqual(before)
  })

  test('dragging back to the start angle puts everything back without an undo step', () => {
    const { barIds, boxes } = stretchedBars([20, 30, 40])
    const before = boxes()
    const { drag, handle } = quarterTurnPreviewOfSelection(barIds.slice(0, 2))
    handleSelectionRotateMove(editor, drag, handle.x, handle.y, false)

    commitRotationDrag(editor, drag)
    expect(boxes()).toEqual(before)
    expect(editor.undo.canUndo).toBe(false)
  })
})

describe('turning text layers together', () => {
  test('keeps their size and glyphs', () => {
    editor = openTestEditor()
    const page = editor.state.currentPageId
    const glyphs = [{ commandsBlob: new Uint8Array([1]), x: 0, y: 0, fontSize: 14 }]
    const texts = [
      { x: 0, textAutoResize: 'WIDTH_AND_HEIGHT' },
      { x: 200, textAutoResize: 'HEIGHT' }
    ] as const
    const ids = texts.map(
      ({ x, textAutoResize }) =>
        editor.graph.createNode('TEXT', page, {
          x,
          y: x,
          width: 80,
          height: 17,
          text: 'abc',
          textAutoResize,
          derivedTextGlyphs: structuredClone(glyphs)
        }).id
    )
    quarterTurnOfSelection(ids)
    for (const id of ids) {
      expect(editor.graph.getNode(id)).toMatchObject({
        rotation: 90,
        width: 80,
        height: 17,
        derivedTextGlyphs: glyphs
      })
    }
  })
})

describe('turning a fill child of a row together with a fixed one', () => {
  test('redo lays the row out as the commit did, and undo puts it back', () => {
    editor = openTestEditor()
    const row = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      x: 100,
      y: 100,
      width: 300,
      height: 120,
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'FIXED',
      itemSpacing: 10
    })
    const fixed = editor.graph.createNode('RECTANGLE', row.id, { width: 60, height: 40 })
    const fill = editor.graph.createNode('RECTANGLE', row.id, {
      width: 50,
      height: 30,
      layoutGrow: 1
    })
    const sibling = editor.graph.createNode('RECTANGLE', row.id, { width: 40, height: 20 })
    editor.runLayoutForNode(row.id)
    const ids = [row.id, fixed.id, fill.id, sibling.id]
    const boxes = () =>
      ids.map((id) => {
        const node = editor.graph.getNode(id)
        return { ...place(node), width: node?.width, height: node?.height }
      })
    const before = boxes()
    const { drag } = quarterTurnPreviewOfSelection([fixed.id, fill.id])
    const during = boxes()

    commitRotationDrag(editor, drag)
    const turned = boxes()
    expect(turned).toEqual(during)

    editor.undoAction()
    expect(boxes()).toEqual(before)

    editor.redoAction()
    expect(boxes()).toEqual(turned)
  })
})

describe('a layer of a read-only library component', () => {
  function layerInComponent(readOnly: boolean) {
    editor = openTestEditor()
    const component = editor.graph.createNode('COMPONENT', editor.state.currentPageId, {
      width: 150,
      height: 150,
      librarySource: {
        identity: { libraryId: 'library', assetKey: 'asset', revisionId: 'revision' },
        sourceNodeId: 'source',
        readOnly
      }
    })
    const a = editor.graph.createNode('RECTANGLE', component.id, {
      x: 0,
      y: 0,
      width: 50,
      height: 50
    })
    const b = editor.graph.createNode('RECTANGLE', component.id, {
      x: 100,
      y: 100,
      width: 50,
      height: 50
    })
    return { a: a.id, b: b.id }
  }

  test.each([
    ['an editable one turns', false, true],
    ['a read-only one does not', true, false]
  ])('%s by its handle alone', (_name, readOnly, turns) => {
    const { a } = layerInComponent(readOnly)
    editor.select([a])
    expect(press(25, -24).hit).toBe(turns)
  })

  test.each([
    ['an editable one turns', false, true],
    ['a read-only one does not', true, false]
  ])('%s in a multi-selection', (_name, readOnly, turns) => {
    const { a, b } = layerInComponent(readOnly)
    editor.select([a, b])
    expect(press(75, -24).hit).toBe(turns)
  })

  function makeReadOnly(layerId: string) {
    const component = editor.graph.getNode(editor.graph.getNode(layerId)?.parentId ?? '')
    if (!component?.librarySource) {
      throw new Error('expected a library component')
    }
    editor.graph.updateNode(component.id, {
      librarySource: { ...component.librarySource, readOnly: true }
    })
  }

  test('a turn of one layer started before the component became read-only does not land', () => {
    const { a } = layerInComponent(false)
    editor.select([a])
    const { drag } = press(25, -24)
    if (drag?.type !== 'rotate') {
      throw new Error('expected a rotation')
    }
    editor.setRotationPreview({ nodeId: a, angle: 30 })
    makeReadOnly(a)

    commitRotationDrag(editor, drag)
    expect(place(editor.graph.getNode(a)).rotation).toBe(0)
    expect(editor.state.rotationPreview).toBe(null)
    expect(editor.undo.canUndo).toBe(false)
  })

  test('a turn of several layers started before the component became read-only does not land', () => {
    const { a, b } = layerInComponent(false)
    const before = [place(editor.graph.getNode(a)), place(editor.graph.getNode(b))]
    const { drag } = quarterTurnPreviewOfSelection([a, b])
    makeReadOnly(a)

    commitRotationDrag(editor, drag)
    expect([place(editor.graph.getNode(a)), place(editor.graph.getNode(b))]).toEqual(before)
    expect(editor.undo.canUndo).toBe(false)
  })

  test('a move after every turning layer became read-only repaints them back in place', () => {
    const { a, b } = layerInComponent(false)
    const before = [place(editor.graph.getNode(a)), place(editor.graph.getNode(b))]
    const { drag, handle } = quarterTurnPreviewOfSelection([a, b])
    makeReadOnly(a)
    const renderVersion = editor.state.renderVersion

    handleSelectionRotateMove(editor, drag, handle.x + 100, handle.y + 80, false)
    expect([place(editor.graph.getNode(a)), place(editor.graph.getNode(b))]).toEqual(before)
    expect(editor.state.renderVersion).toBeGreaterThan(renderVersion)
  })
})

function stretchedFramesWithPinnedLayer() {
  editor = openTestEditor()
  const column = editor.graph.createNode('FRAME', editor.state.currentPageId, {
    x: 100,
    y: 100,
    width: 100,
    height: 1,
    layoutMode: 'VERTICAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'FIXED'
  })
  const bars = [20, 30].map((height) =>
    editor.graph.createNode('FRAME', column.id, { width: 100, height, layoutAlignSelf: 'STRETCH' })
  )
  const pinned = editor.graph.createNode('RECTANGLE', bars[0].id, {
    y: 15,
    width: 10,
    height: 5,
    verticalConstraint: 'MAX'
  })
  editor.runLayoutForNode(column.id)
  const ids = [column.id, ...bars.map((bar) => bar.id), pinned.id]
  const boxes = () =>
    ids.map((id) => {
      const node = editor.graph.getNode(id)
      return { ...place(node), width: node?.width, height: node?.height }
    })
  const pinnedY = () => editor.graph.getNode(pinned.id)?.y
  return { barIds: bars.map((bar) => bar.id), boxes, pinnedY }
}

describe('a turn of a frame whose layer is pinned to its bottom', () => {
  test('undo and redo move the pinned layer with the frame, again and again', () => {
    const { barIds, boxes, pinnedY } = stretchedFramesWithPinnedLayer()
    const before = boxes()
    quarterTurnOfSelection(barIds)
    const turned = boxes()
    expect(pinnedY()).toBe(95)

    for (let cycle = 0; cycle < 2; cycle++) {
      editor.undoAction()
      expect(boxes()).toEqual(before)
      editor.redoAction()
      expect(boxes()).toEqual(turned)
    }
  })

  test('cancelling after several moves puts the pinned layer back', () => {
    const { barIds, boxes } = stretchedFramesWithPinnedLayer()
    const before = boxes()
    const { drag, handle } = quarterTurnPreviewOfSelection(barIds)
    handleSelectionRotateMove(editor, drag, handle.x + 100, handle.y, false)
    handleSelectionRotateMove(editor, drag, handle.x + 100, handle.y + 100, false)
    expect(boxes()).not.toEqual(before)

    cancelRotationDrag(editor, drag)
    expect(boxes()).toEqual(before)
  })

  test('dragging back to the start angle puts the pinned layer back without an undo step', () => {
    const { barIds, boxes } = stretchedFramesWithPinnedLayer()
    const before = boxes()
    const { drag, handle } = quarterTurnPreviewOfSelection(barIds)
    handleSelectionRotateMove(editor, drag, handle.x, handle.y, false)

    commitRotationDrag(editor, drag)
    expect(boxes()).toEqual(before)
    expect(editor.undo.canUndo).toBe(false)
  })

  test('a commit after several moves turns it as one turn from the start would', () => {
    const { barIds, boxes } = stretchedFramesWithPinnedLayer()
    const { drag, handle } = quarterTurnPreviewOfSelection(barIds)
    const during = boxes()
    handleSelectionRotateMove(editor, drag, handle.x + 100, handle.y, false)
    handleSelectionRotateMove(editor, drag, drag.centerX + 100, drag.centerY, false)
    expect(boxes()).toEqual(during)

    commitRotationDrag(editor, drag)
    expect(boxes()).toEqual(during)
  })
})
