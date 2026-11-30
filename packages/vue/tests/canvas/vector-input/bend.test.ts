import { afterEach, describe, expect, test } from 'bun:test'

import { ref } from 'vue'

import { createEditor, type Editor } from '@open-pencil/core'

import { handleBendHandleMove, handleNodeEditPointerUp } from '#vue/canvas/vector-input/input'
import type { DragState } from '#vue/shared/input/types'
import { handleNodeEditDown } from '#vue/shared/input/vector'

let editor: Editor

afterEach(() => editor.dispose())

const zero = { x: 0, y: 0 }

/** Figma's probe path (0,0) → (10,10) → (0,20) in edit mode, at `zoom`. */
function setup(zoom: number) {
  editor = createEditor()
  const path = editor.graph.createNode('VECTOR', editor.state.currentPageId, {
    width: 10,
    height: 20,
    vectorNetwork: {
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 20 }
      ],
      segments: [
        { start: 0, end: 1, tangentStart: zero, tangentEnd: zero },
        { start: 1, end: 2, tangentStart: zero, tangentEnd: zero }
      ],
      regions: []
    }
  })
  editor.state.zoom = zoom
  editor.enterNodeEditMode(path.id)
}

/** A Ctrl-drag from the middle point to `x`, `y`; the handles it leaves, into and out of it. */
function bend(x: number, y: number) {
  const started: { drag: DragState | null } = { drag: null }
  handleNodeEditDown({ ctrlKey: true } as MouseEvent, 10, 10, editor, (d) => {
    started.drag = d
  })
  const drag = started.drag
  if (drag?.type !== 'bend-handle') throw new Error('expected a bend')
  for (let step = 0; step < 3; step++) handleBendHandleMove(drag, x, y, {} as MouseEvent, editor)
  handleNodeEditPointerUp(ref(drag), editor)
  const [into, out] = editor.getNodeEditState()?.segments ?? []
  return [into.tangentEnd, out.tangentStart].map(({ x, y }) => [x + 0, y + 0])
}

// Figma desktop, Bend tool from the middle point; cursors as the screen pixels CDP sent.
describe('bending a point', () => {
  test('the handle reaches the cursor on the half-pixel grid, the other mirrors it', () => {
    for (const [x, y, hx, hy] of [
      [10.25, 14.25, 0.5, 4.5],
      [11.125, 16.625, 1, 6.5],
      [9.375, 15.125, -0.5, 5],
      [12.5, 10, 2.5, 0]
    ]) {
      setup(8)
      const [into, out] = bend(x, y)
      // The handle toward the drag is whichever side faces it; the sideways drag faces the first.
      const toward = hy === 0 ? into : out
      const away = hy === 0 ? out : into
      expect(toward).toEqual([hx, hy])
      expect(away).toEqual([-hx + 0, -hy + 0])
      expect(editor.getNodeEditState()?.vertices[1]).toMatchObject({ x: 10, y: 10 })
      editor.dispose()
    }
    editor = createEditor()
  })

  test('a cursor within 8 screen pixels of the point takes the handles away', () => {
    setup(8)
    expect(bend(10, 10.875)).toEqual([
      [0, 0],
      [0, 0]
    ])
    editor.dispose()
    setup(8)
    expect(bend(10, 11)).toEqual([
      [0, -1],
      [0, 1]
    ])
  })

  test('a drag of a few screen pixels bends, however far in at the zoom', () => {
    setup(32)
    expect(bend(10, 10.25)).toEqual([
      [0, -0.5],
      [0, 0.5]
    ])
  })

  test('the handle lines up with the path’s other points', () => {
    setup(1)
    expect(bend(13, 23)).toEqual([
      [-3, -10],
      [3, 10]
    ])
  })
})
