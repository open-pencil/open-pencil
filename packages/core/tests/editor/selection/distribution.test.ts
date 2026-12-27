import { describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { getAbsolutePositionFull } from '@open-pencil/scene-graph/coordinate'

function positions(editor: ReturnType<typeof createEditor>, ids: string[], axis: 'x' | 'y') {
  return ids.map((id) => editor.graph.getNode(id)?.[axis])
}

function absoluteAnchor(
  editor: ReturnType<typeof createEditor>,
  id: string,
  axis: 'horizontal' | 'vertical',
  mode: 'start' | 'center' | 'end'
) {
  const node = editor.graph.getNode(id)
  if (!node) throw new Error(`Missing node ${id}`)
  const bounds = getAbsolutePositionFull(node, editor.graph)
  const coordinate = axis === 'horizontal' ? bounds.boundX : bounds.boundY
  const size = axis === 'horizontal' ? bounds.width : bounds.height
  if (mode === 'start') return coordinate
  if (mode === 'center') return coordinate + size / 2
  return coordinate + size
}

function absoluteCrossStarts(
  editor: ReturnType<typeof createEditor>,
  ids: string[],
  axis: 'horizontal' | 'vertical'
) {
  return ids.map((id) => {
    const node = editor.graph.getNode(id)
    if (!node) throw new Error(`Missing node ${id}`)
    const bounds = getAbsolutePositionFull(node, editor.graph)
    return axis === 'horizontal' ? bounds.boundY : bounds.boundX
  })
}

describe('distribute nodes', () => {
  test('distributes start, center, and end anchors on uneven layers', () => {
    const cases = [
      {
        axis: 'horizontal' as const,
        mode: 'start' as const,
        coordinate: 'x' as const,
        expected: [0, 150, 300]
      },
      {
        axis: 'horizontal' as const,
        mode: 'center' as const,
        coordinate: 'x' as const,
        expected: [0, 125, 300]
      },
      {
        axis: 'horizontal' as const,
        mode: 'end' as const,
        coordinate: 'x' as const,
        expected: [0, 100, 300]
      },
      {
        axis: 'vertical' as const,
        mode: 'start' as const,
        coordinate: 'y' as const,
        expected: [0, 120, 240]
      },
      {
        axis: 'vertical' as const,
        mode: 'center' as const,
        coordinate: 'y' as const,
        expected: [0, 95, 240]
      },
      {
        axis: 'vertical' as const,
        mode: 'end' as const,
        coordinate: 'y' as const,
        expected: [0, 70, 240]
      }
    ]

    for (const { axis, mode, coordinate, expected } of cases) {
      const editor = createEditor()
      const pageId = editor.state.currentPageId
      const a = editor.graph.createNode('RECTANGLE', pageId, { x: 0, y: 0, width: 40, height: 20 })
      const b = editor.graph.createNode('RECTANGLE', pageId, {
        x: 70,
        y: 60,
        width: 100,
        height: 80
      })
      const c = editor.graph.createNode('RECTANGLE', pageId, {
        x: 300,
        y: 240,
        width: 60,
        height: 40
      })

      editor.distributeNodes([a.id, b.id, c.id], axis, mode)

      expect(positions(editor, [a.id, b.id, c.id], coordinate)).toEqual(expected)
    }
  })

  test('preserves nested selected outer anchors', () => {
    const cases = [
      { axis: 'horizontal' as const, mode: 'start' as const },
      { axis: 'horizontal' as const, mode: 'center' as const },
      { axis: 'horizontal' as const, mode: 'end' as const },
      { axis: 'vertical' as const, mode: 'start' as const },
      { axis: 'vertical' as const, mode: 'center' as const },
      { axis: 'vertical' as const, mode: 'end' as const }
    ]

    for (const { axis, mode } of cases) {
      const editor = createEditor()
      const pageId = editor.state.currentPageId
      const anchorOffset = (size: number) => {
        if (mode === 'start') return 0
        if (mode === 'center') return size / 2
        return size
      }
      const independentAxis = -anchorOffset(10)
      const frameAxis = 50 - anchorOffset(100)
      const childAxis = 70 - frameAxis - anchorOffset(10)
      const independent = editor.graph.createNode('RECTANGLE', pageId, {
        x: axis === 'horizontal' ? independentAxis : 10,
        y: axis === 'vertical' ? independentAxis : 10,
        width: 10,
        height: 10
      })
      const frame = editor.graph.createNode('FRAME', pageId, {
        x: axis === 'horizontal' ? frameAxis : 20,
        y: axis === 'vertical' ? frameAxis : 20,
        width: 100,
        height: 100
      })
      const child = editor.graph.createNode('RECTANGLE', frame.id, {
        x: axis === 'horizontal' ? childAxis : 30,
        y: axis === 'vertical' ? childAxis : 30,
        width: 10,
        height: 10
      })
      const ids = [independent.id, frame.id, child.id]
      const beforeCross = absoluteCrossStarts(editor, ids, axis)
      const anchors = () => ids.map((id) => absoluteAnchor(editor, id, axis, mode))

      expect(anchors()).toEqual([0, 50, 70])
      editor.distributeNodes([child.id, independent.id, frame.id], axis, mode)

      expect(anchors()).toEqual([0, 35, 70])
      expect(absoluteCrossStarts(editor, ids, axis)).toEqual(beforeCross)

      if (axis === 'horizontal' && mode === 'start') {
        editor.undoAction()
        expect(anchors()).toEqual([0, 50, 70])
        expect(editor.undo.canUndo).toBe(false)
        editor.redoAction()
        expect(anchors()).toEqual([0, 35, 70])
      }
    }
  })

  test('distributes horizontal spacing while preserving outer bounds', () => {
    const editor = createEditor()
    const pageId = editor.state.currentPageId
    const first = editor.graph.createNode('RECTANGLE', pageId, { x: 0, width: 10, height: 10 })
    const middle = editor.graph.createNode('RECTANGLE', pageId, { x: 80, width: 20, height: 10 })
    const last = editor.graph.createNode('RECTANGLE', pageId, { x: 130, width: 30, height: 10 })

    editor.distributeNodes([first.id, middle.id, last.id], 'horizontal')

    expect(positions(editor, [first.id, middle.id, last.id], 'x')).toEqual([0, 60, 130])
  })

  test('sorts nodes geometrically before distributing vertical spacing', () => {
    const editor = createEditor()
    const pageId = editor.state.currentPageId
    const bottom = editor.graph.createNode('RECTANGLE', pageId, { y: 100, width: 10, height: 20 })
    const top = editor.graph.createNode('RECTANGLE', pageId, { y: 0, width: 10, height: 10 })
    const middle = editor.graph.createNode('RECTANGLE', pageId, { y: 70, width: 10, height: 10 })

    editor.distributeNodes([bottom.id, top.id, middle.id], 'vertical')

    expect(positions(editor, [top.id, middle.id, bottom.id], 'y')).toEqual([0, 50, 100])
  })

  test('distributes in world space inside a rotated parent', () => {
    const editor = createEditor()
    const parent = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      x: 200,
      y: 100,
      width: 200,
      height: 200,
      rotation: 90
    })
    const first = editor.graph.createNode('RECTANGLE', parent.id, {
      x: 0,
      y: 0,
      width: 10,
      height: 10
    })
    const middle = editor.graph.createNode('RECTANGLE', parent.id, {
      x: 0,
      y: 80,
      width: 10,
      height: 20
    })
    const last = editor.graph.createNode('RECTANGLE', parent.id, {
      x: 0,
      y: 130,
      width: 10,
      height: 30
    })
    const nodes = [first, middle, last]
    const before = new Map(
      nodes.map((node) => [node.id, getAbsolutePositionFull(node, editor.graph)])
    )

    editor.distributeNodes(
      nodes.map((node) => node.id),
      'horizontal'
    )

    const after = nodes
      .map((node) => getAbsolutePositionFull(node, editor.graph))
      .sort((a, b) => a.boundX - b.boundX)
    const firstGap = after[1].boundX - (after[0].boundX + after[0].width)
    const secondGap = after[2].boundX - (after[1].boundX + after[1].width)
    expect(firstGap).toBeCloseTo(secondGap)
    for (const node of nodes) {
      expect(getAbsolutePositionFull(node, editor.graph).boundY).toBeCloseTo(
        before.get(node.id)?.boundY ?? 0
      )
    }
  })

  test('distributes page-space centers through a rotated parent', () => {
    const editor = createEditor()
    const parent = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      x: 200,
      y: 100,
      width: 200,
      height: 200,
      rotation: 90
    })
    const nodes = [
      editor.graph.createNode('RECTANGLE', parent.id, { x: 0, y: 0, width: 10, height: 10 }),
      editor.graph.createNode('RECTANGLE', parent.id, { x: 0, y: 80, width: 10, height: 20 }),
      editor.graph.createNode('RECTANGLE', parent.id, { x: 0, y: 130, width: 10, height: 30 })
    ]
    const beforeCross = new Map(
      nodes.map((node) => [node.id, getAbsolutePositionFull(node, editor.graph).boundY])
    )

    editor.distributeNodes(
      nodes.map((node) => node.id),
      'horizontal',
      'center'
    )

    const after = nodes
      .map((node) => getAbsolutePositionFull(node, editor.graph))
      .sort((a, b) => a.boundX - b.boundX)
    const centers = after.map((bounds) => bounds.boundX + bounds.width / 2)
    expect(centers[1] - centers[0]).toBeCloseTo(centers[2] - centers[1])
    for (const node of nodes) {
      expect(getAbsolutePositionFull(node, editor.graph).boundY).toBeCloseTo(
        beforeCross.get(node.id) ?? 0
      )
    }
  })

  test('rejects normal auto-layout children but permits absolute children', () => {
    const editor = createEditor()
    const parent = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      layoutMode: 'HORIZONTAL'
    })
    const flowIds = [0, 1, 2].map(() => editor.graph.createNode('RECTANGLE', parent.id).id)

    expect(editor.canDistributeNodes(flowIds)).toBe(false)
    editor.distributeNodes(flowIds, 'horizontal')
    expect(editor.undo.canUndo).toBe(false)
    editor.distributeNodes(flowIds, 'horizontal', 'start')
    expect(editor.undo.canUndo).toBe(false)

    for (const id of flowIds) editor.graph.updateNode(id, { layoutPositioning: 'ABSOLUTE' })
    expect(editor.canDistributeNodes(flowIds)).toBe(true)
  })

  test('records anchor distribution in undo history', () => {
    const editor = createEditor()
    const pageId = editor.state.currentPageId
    const first = editor.graph.createNode('RECTANGLE', pageId, { x: 0, width: 40, height: 20 })
    const middle = editor.graph.createNode('RECTANGLE', pageId, { x: 70, width: 100, height: 80 })
    const last = editor.graph.createNode('RECTANGLE', pageId, { x: 300, width: 60, height: 40 })
    const ids = [first.id, middle.id, last.id]

    editor.distributeNodes(ids, 'horizontal', 'end')
    expect(positions(editor, ids, 'x')).toEqual([0, 100, 300])

    editor.undoAction()
    expect(positions(editor, ids, 'x')).toEqual([0, 70, 300])
    expect(editor.undo.canUndo).toBe(false)

    editor.redoAction()
    expect(positions(editor, ids, 'x')).toEqual([0, 100, 300])
  })

  test('records distribution in undo history', () => {
    const editor = createEditor()
    const pageId = editor.state.currentPageId
    const first = editor.graph.createNode('RECTANGLE', pageId, { x: 0, width: 10, height: 10 })
    const middle = editor.graph.createNode('RECTANGLE', pageId, { x: 80, width: 20, height: 10 })
    const last = editor.graph.createNode('RECTANGLE', pageId, { x: 130, width: 30, height: 10 })
    const ids = [first.id, middle.id, last.id]

    editor.distributeNodes(ids, 'horizontal')
    expect(positions(editor, ids, 'x')).toEqual([0, 60, 130])

    editor.undoAction()
    expect(positions(editor, ids, 'x')).toEqual([0, 80, 130])

    editor.redoAction()
    expect(positions(editor, ids, 'x')).toEqual([0, 60, 130])
  })
})

// Figma desktop 126: Spacing reads the gaps of a row or column and typing a value spaces it from
// its first layer; layers apart on both axes have no spacing.
describe('selection spacing', () => {
  function row() {
    const editor = createEditor()
    const pageId = editor.state.currentPageId
    const a = editor.graph.createNode('RECTANGLE', pageId, { x: 0, y: 180, width: 100, height: 80 })
    const b = editor.graph.createNode('RECTANGLE', pageId, {
      x: 140,
      y: 180,
      width: 120,
      height: 80
    })
    const c = editor.graph.createNode('ELLIPSE', pageId, { x: 320, y: 180, width: 80, height: 80 })
    return { editor, ids: [c.id, a.id, b.id], a, b, c }
  }

  test('reads the gaps along a row in order', () => {
    const { editor, ids } = row()
    expect(editor.selectionSpacing(ids)).toEqual({ axis: 'horizontal', gaps: [40, 60] })
  })

  test('works out a spacing without moving a layer, read-only documents included', () => {
    const { editor, ids, a, b, c } = row()
    editor.setReadOnly(true)
    const spacer = editor.selectionSpacer(ids)
    expect(spacer?.(10)).toEqual(
      new Map([
        [b.id, { x: 110, y: 180 }],
        [c.id, { x: 240, y: 180 }]
      ])
    )
    expect(positions(editor, [a.id, b.id, c.id], 'x')).toEqual([0, 140, 320])
    editor.dispose()
  })

  test('spaces the row from its first layer', () => {
    const { editor, ids, a, b, c } = row()
    editor.setSelectionSpacing(ids, 10)
    expect(positions(editor, [a.id, b.id, c.id], 'x')).toEqual([0, 110, 240])
    editor.undo.undo()
    expect(positions(editor, [a.id, b.id, c.id], 'x')).toEqual([0, 140, 320])
  })

  test('reads a column when the layers overlap across it', () => {
    const editor = createEditor()
    const pageId = editor.state.currentPageId
    const rect = editor.graph.createNode('RECTANGLE', pageId, {
      x: 0,
      y: 180,
      width: 100,
      height: 80
    })
    const text = editor.graph.createNode('TEXT', pageId, { x: 0, y: 300, width: 39, height: 19 })
    expect(editor.selectionSpacing([text.id, rect.id])).toEqual({ axis: 'vertical', gaps: [40] })
  })

  test('has no spacing for layers apart on both axes', () => {
    const editor = createEditor()
    const pageId = editor.state.currentPageId
    const rect = editor.graph.createNode('RECTANGLE', pageId, {
      x: 110,
      y: 180,
      width: 120,
      height: 80
    })
    const text = editor.graph.createNode('TEXT', pageId, { x: 0, y: 300, width: 39, height: 19 })
    expect(editor.selectionSpacing([text.id, rect.id])).toBeNull()
  })
})
