import { afterEach, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { getWorldHandles } from '@open-pencil/scene-graph/coordinate'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import {
  commitRotationDrag,
  handleSelectionRotateMove,
  tryStartRotation
} from '#vue/canvas/transform/rotation'
import { selectionBox } from '#vue/shared/input/resize/selection'
import type { DragState } from '#vue/shared/input/types'

let editor: Editor

afterEach(() => editor.dispose())

test('layers inside a skewed frame turn on the canvas with their shape, and undo gives it back', () => {
  editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const frame = graph.createNode('FRAME', page, { width: 400, height: 400, skew: 30 })
  const size = { width: 80, height: 50 }
  const ids = [
    graph.createNode('RECTANGLE', frame.id, { x: 60, y: 60, rotation: 20, ...size }).id,
    graph.createNode('ELLIPSE', frame.id, { x: 220, y: 200, ...size }).id
  ]
  editor.select(ids)
  const corners = (id: string) => {
    const node = graph.getNode(id)
    if (!node) throw new Error('missing layer')
    const { nw, ne, se, sw } = getWorldHandles(node, graph)
    return [nw, ne, se, sw]
  }
  const rounded = (points: Vector[]) =>
    points.flatMap(({ x, y }) => [Math.round(x * 100) / 100 + 0, Math.round(y * 100) / 100 + 0])
  const before = ids.map(corners)
  const shapes = ids.map((id) => ({ ...graph.getNode(id) }))
  const box = selectionBox(editor)
  if (!box) throw new Error('missing box')
  const pivot = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const started: { drag: DragState | null } = { drag: null }
  tryStartRotation(
    editor,
    (next) => {
      started.drag = next
    },
    pivot.x,
    box.y - 24
  )
  const { drag } = started
  if (drag?.type !== 'rotate-selection') throw new Error('expected a selection rotation')

  handleSelectionRotateMove(editor, drag, pivot.x + 100, pivot.y, false)
  commitRotationDrag(editor, drag)

  // A quarter turn about the pivot takes every corner with it.
  const turned = before.map((points) =>
    points.map(({ x, y }) => ({ x: pivot.x - (y - pivot.y), y: pivot.y + (x - pivot.x) }))
  )
  expect(ids.map(corners).map(rounded)).toEqual(turned.map(rounded))
  editor.undoAction()
  for (const [index, id] of ids.entries()) {
    const { x, y, width, height, rotation, skew } = shapes[index]
    expect(graph.getNode(id)).toMatchObject({ x, y, width, height, rotation, skew })
  }
  editor.redoAction()
  expect(ids.map(corners).map(rounded)).toEqual(turned.map(rounded))
})
