import { describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { expectDefined } from '@open-pencil/test-support/assert'

function scene() {
  const editor = createEditor()
  const outer = editor.graph.createNode('FRAME', editor.state.currentPageId, {
    x: 100,
    y: 100,
    width: 500,
    height: 300,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG',
    itemSpacing: 24,
    paddingTop: 20,
    paddingRight: 20,
    paddingBottom: 20,
    paddingLeft: 20
  })
  const frame = editor.graph.createNode('FRAME', outer.id, { width: 260, height: 180 })
  const first = editor.graph.createNode('RECTANGLE', frame.id, {
    x: 20,
    y: 35,
    width: 90,
    height: 40
  })
  const second = editor.graph.createNode('FRAME', frame.id, {
    x: 145,
    y: 95,
    width: 80,
    height: 55,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED',
    paddingLeft: 10,
    paddingTop: 10,
    paddingRight: 10,
    paddingBottom: 10,
    layoutAlignSelf: 'STRETCH'
  })
  editor.graph.createNode('RECTANGLE', second.id, {
    width: 60,
    height: 20,
    layoutGrow: 1
  })
  const sibling = editor.graph.createNode('RECTANGLE', outer.id, { width: 100, height: 70 })
  editor.runLayoutForNode(outer.id)
  editor.select([frame.id])
  return { editor, outer, frame, first, second, sibling }
}

function layoutState(editor: Editor) {
  return [...editor.graph.nodes.values()].map((node) => ({
    id: node.id,
    parentId: node.parentId,
    childIds: [...node.childIds],
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
    rotation: node.rotation,
    layoutMode: node.layoutMode,
    primaryAxisSizing: node.primaryAxisSizing,
    counterAxisSizing: node.counterAxisSizing,
    itemSpacing: node.itemSpacing,
    paddingTop: node.paddingTop,
    paddingRight: node.paddingRight,
    paddingBottom: node.paddingBottom,
    paddingLeft: node.paddingLeft,
    gridTemplateColumns: structuredClone(node.gridTemplateColumns),
    gridTemplateRows: structuredClone(node.gridTemplateRows)
  }))
}

describe('layout mode history', () => {
  for (const mode of ['VERTICAL', 'HORIZONTAL', 'GRID'] as const) {
    test(`undo adding ${mode} restores children, descendants, and surrounding Hug layout exactly`, () => {
      const { editor, frame, first } = scene()
      try {
        const before = layoutState(editor)
        editor.setLayoutMode(frame.id, mode)
        const after = layoutState(editor)
        expect(after).not.toEqual(before)
        expect(first.y).not.toBe(35)
        for (let cycle = 0; cycle < 2; cycle++) {
          editor.undoAction()
          expect(layoutState(editor)).toEqual(before)
          expect(editor.undo.canUndo).toBe(false)
          editor.redoAction()
          expect(layoutState(editor)).toEqual(after)
        }
      } finally {
        editor.dispose()
      }
    })
  }

  test('switching direction and removing layout each restore the previous geometry in one undo step', () => {
    const { editor, frame } = scene()
    try {
      editor.setLayoutMode(frame.id, 'VERTICAL')
      const vertical = layoutState(editor)
      editor.setLayoutMode(frame.id, 'HORIZONTAL')
      const horizontal = layoutState(editor)
      editor.setLayoutMode(frame.id, 'NONE')
      editor.undoAction()
      expect(layoutState(editor)).toEqual(horizontal)
      editor.undoAction()
      expect(layoutState(editor)).toEqual(vertical)
    } finally {
      editor.dispose()
    }
  })

  test('setting the existing layout mode leaves undo history untouched', () => {
    const { editor, frame } = scene()
    try {
      editor.setLayoutMode(frame.id, 'NONE')
      expect(editor.undo.canUndo).toBe(false)
    } finally {
      editor.dispose()
    }
  })
})

test('undo wrapping a nested selection restores parent order and all affected geometry', () => {
  const { editor, frame, first, second } = scene()
  try {
    editor.select([second.id, first.id])
    const before = layoutState(editor)
    editor.wrapInAutoLayout()
    const after = layoutState(editor)
    for (let cycle = 0; cycle < 2; cycle++) {
      editor.undoAction()
      expect(layoutState(editor)).toEqual(before)
      expect(editor.state.selectedIds).toEqual(new Set([second.id, first.id]))
      expect(frame.childIds).toEqual([first.id, second.id])
      expect(editor.undo.canUndo).toBe(false)
      editor.redoAction()
      expect(layoutState(editor)).toEqual(after)
    }
  } finally {
    editor.dispose()
  }
})

// Figma places a new container in the slot of the topmost selected layer.
test('the wrapper takes the slot of the topmost selected layer', () => {
  const editor = createEditor()
  try {
    const parent = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      width: 600,
      height: 200
    })
    const [a, b, c, d] = ['A', 'B', 'C', 'D'].map((name, index) =>
      editor.graph.createNode('RECTANGLE', parent.id, {
        name,
        x: 20 + index * 140,
        y: 40,
        width: 80,
        height: 60
      })
    )
    editor.select([d.id, b.id])
    const frameId = editor.wrapInAutoLayout()
    expect(parent.childIds).toEqual([a.id, c.id, expectDefined(frameId, 'wrapper')])
    editor.undoAction()
    expect(parent.childIds).toEqual([a.id, b.id, c.id, d.id])
  } finally {
    editor.dispose()
  }
})

// Recorded from Figma's Shift+A: layers sorted by their centres, the axis with the larger smallest
// gap between neighbours wins.
describe('the direction of a new auto layout', () => {
  const cases: [string, [number, number, number, number][], 'HORIZONTAL' | 'VERTICAL', number[]][] =
    [
      [
        'a column with one long text',
        [
          [0, 0, 400, 20],
          [0, 30, 120, 20]
        ],
        'VERTICAL',
        [0, 1]
      ],
      [
        'a row of tall layers',
        [
          [0, 0, 20, 200],
          [30, 0, 20, 200]
        ],
        'HORIZONTAL',
        [0, 1]
      ],
      [
        'steps further apart across',
        [
          [0, 0, 100, 20],
          [150, 30, 100, 20]
        ],
        'HORIZONTAL',
        [0, 1]
      ],
      [
        'steps further apart down',
        [
          [0, 0, 100, 20],
          [30, 100, 100, 20]
        ],
        'VERTICAL',
        [0, 1]
      ],
      [
        'equal gaps',
        [
          [0, 0, 40, 40],
          [60, 60, 40, 40]
        ],
        'VERTICAL',
        [0, 1]
      ],
      [
        'layers overlapping least down',
        [
          [0, 0, 300, 20],
          [100, 10, 300, 20]
        ],
        'VERTICAL',
        [0, 1]
      ],
      [
        'a row with one layer lower',
        [
          [100, 0, 40, 40],
          [50, 30, 40, 40],
          [0, 0, 40, 40]
        ],
        'HORIZONTAL',
        [2, 1, 0]
      ],
      [
        'three layers, one pair overlapping across',
        [
          [0, 0, 40, 40],
          [140, 50, 40, 40],
          [150, 100, 40, 40]
        ],
        'VERTICAL',
        [0, 1, 2]
      ],
      [
        'a narrow layer on the left edge of a wide one',
        [
          [0, 0, 100, 100],
          [0, 30, 10, 100]
        ],
        'HORIZONTAL',
        [1, 0]
      ],
      [
        'the same, selected the other way round',
        [
          [0, 30, 10, 100],
          [0, 0, 100, 100]
        ],
        'HORIZONTAL',
        [0, 1]
      ],
      [
        'a narrow layer inside a wide one',
        [
          [0, 0, 100, 100],
          [10, 30, 20, 100]
        ],
        'HORIZONTAL',
        [1, 0]
      ],
      [
        'a short layer on the top edge of a tall one',
        [
          [0, 0, 100, 100],
          [30, 0, 100, 10]
        ],
        'VERTICAL',
        [1, 0]
      ]
    ]
  for (const [name, boxes, direction, order] of cases)
    test(name, () => {
      const editor = createEditor()
      try {
        const ids = boxes.map(
          ([x, y, width, height]) =>
            editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
              x,
              y,
              width,
              height
            }).id
        )
        editor.select(ids)
        const frame = editor.graph.getNode(expectDefined(editor.wrapInAutoLayout(), 'wrapper'))
        expect(frame?.layoutMode).toBe(direction)
        expect(frame?.childIds).toEqual(order.map((index) => ids[index]))
      } finally {
        editor.dispose()
      }
    })
})

test('auto layout removed from a legacy frame comes back new, and undo brings the legacy one back', () => {
  const { editor, second } = scene()
  try {
    editor.graph.updateNode(second.id, { shrinksPastPadding: true })
    const flag = () => editor.graph.getNode(second.id)?.shrinksPastPadding
    editor.setLayoutMode(second.id, 'NONE')
    editor.setLayoutMode(second.id, 'HORIZONTAL')
    expect(flag()).toBe(false)
    editor.undoAction()
    editor.undoAction()
    expect(flag()).toBe(true)
    editor.redoAction()
    expect(flag()).toBe(false)
  } finally {
    editor.dispose()
  }
})
