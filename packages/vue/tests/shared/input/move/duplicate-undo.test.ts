import { describe, expect, test } from 'bun:test'

import type { SceneNode } from '@open-pencil/scene-graph'

import { duplicateAndDrag, handleMoveMove, handleMoveUp } from '#vue/shared/input/move/drag'

import { createMoveHarness } from './harness'

const PADDED = { itemSpacing: 10, paddingLeft: 10, paddingRight: 10, paddingTop: 10 }

const TARGETS: Record<string, Partial<SceneNode>> = {
  'an auto layout row': { layoutMode: 'HORIZONTAL', ...PADDED },
  'an auto layout column': { layoutMode: 'VERTICAL', ...PADDED },
  'a wrapped row': {
    layoutMode: 'HORIZONTAL',
    layoutWrap: 'WRAP',
    counterAxisSpacing: 10,
    ...PADDED
  },
  'a grid': {
    layoutMode: 'GRID',
    gridTemplateColumns: [
      { sizing: 'FR', value: 1 },
      { sizing: 'FR', value: 1 }
    ],
    gridTemplateRows: [
      { sizing: 'FR', value: 1 },
      { sizing: 'FR', value: 1 },
      { sizing: 'FR', value: 1 }
    ]
  },
  'a frame': {}
}

function altDragCase(target: Partial<SceneNode> | null, inside: boolean, count: number) {
  const { editor, page, node } = createMoveHarness()
  editor.state.snappingPreferences = { geometry: false, objects: false, pixelGrid: false }
  const box = { x: 300, y: 0, width: 160, height: 200 }
  const targetId = target ? node('FRAME', page, { ...box, ...target }).id : page
  const names = ['A', 'B', 'C']
  const held = names.map((name, i) => node('RECTANGLE', targetId, { name, x: i * 50 }))
  editor.runLayoutForNode(targetId)
  const loose = [0, 60].map((y) => node('RECTANGLE', page, { name: 'Loose', y: 300 + y }))
  const picked = (inside ? held : loose).slice(0, count).map(({ id }) => id)
  const layers = () =>
    editor.graph.flattenTree(page).map(({ node: layer }) => {
      const { id, parentId, childIds, x, y, width, height } = layer
      return { id, parentId, childIds: [...childIds], x, y, width, height }
    })

  function altDrag() {
    editor.select(picked)
    const grab = editor.graph.getAbsolutePosition(picked[0])
    const from = { x: grab.x + 20, y: grab.y + 20 }
    const to = target ? { x: 312, y: 12 } : { x: 700, y: 500 }
    const { drag } = duplicateAndDrag(from.x, from.y, from.x, from.y, editor)
    handleMoveMove(drag, to.x, to.y, to.x, to.y, editor)
    handleMoveUp(drag, editor)
  }

  return { editor, targetId, picked, layers, altDrag }
}

describe('undoing an Alt drag takes the copies away, and redo brings them back', () => {
  const targets = [...Object.entries(TARGETS), ['the page', null] as const]
  const cases = targets.flatMap(([name, target]) =>
    [true, false].flatMap((inside) =>
      [1, 2].map((count) => ({
        name: `${count} from ${inside ? 'inside' : 'outside'} ${name}`,
        target,
        inside,
        count
      }))
    )
  )
  test.each(cases)('$name', ({ target, inside, count }) => {
    const { editor, targetId, picked, layers, altDrag } = altDragCase(target, inside, count)
    const before = layers()
    const heldBefore = editor.graph.getChildren(targetId).length

    altDrag()
    const dropped = layers()
    const copies = [...editor.state.selectedIds]
    expect(editor.graph.getChildren(targetId)).toHaveLength(heldBefore + count)
    expect(copies.map((id) => editor.graph.getNode(id)?.parentId)).toEqual(
      copies.map(() => targetId)
    )

    for (let round = 0; round < 2; round++) {
      editor.undoAction()
      expect(layers()).toEqual(before)
      expect([...editor.state.selectedIds]).toEqual(picked)
      expect(editor.undo.canUndo).toBe(false)

      editor.redoAction()
      expect(layers()).toEqual(dropped)
      expect([...editor.state.selectedIds]).toEqual(copies)
    }
  })
})

test('undoing an Alt drag of a section keeps the layer it landed on, and redo covers it again', () => {
  const { editor, page, node } = createMoveHarness()
  editor.state.snappingPreferences = { geometry: false, objects: false, pixelGrid: false }
  const section = node('SECTION', page, { width: 60, height: 60 }).id
  const covered = node('RECTANGLE', page, { x: 320, y: 20, width: 20, height: 20 }).id
  editor.select([section])
  const { drag, originals } = duplicateAndDrag(10, 10, 10, 10, editor)
  handleMoveMove(drag, 310, 10, 310, 10, editor)
  handleMoveUp(drag, editor)
  const [copy] = originals.keys()
  expect(editor.graph.getNode(copy)?.childIds).toEqual([covered])

  for (let round = 0; round < 2; round++) {
    editor.undoAction()
    expect(editor.graph.getNode(page)?.childIds).toEqual([section, covered])
    expect(editor.graph.getAbsolutePosition(covered)).toEqual({ x: 320, y: 20 })
    editor.redoAction()
    expect(editor.graph.getNode(page)?.childIds).toEqual([section, copy])
    expect(editor.graph.getNode(copy)?.childIds).toEqual([covered])
    expect(editor.graph.getAbsolutePosition(covered)).toEqual({ x: 320, y: 20 })
  }
})
