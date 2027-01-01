import { describe, expect, mock, test } from 'bun:test'

import { reactive, ref } from 'vue'

import { createDefaultEditorState, type Editor } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'
import { openTestEditor } from '@open-pencil/test-support/editor'

import { startPenInput, updatePenHover } from '#vue/canvas/pen/input'
import { resolveVertexSnap } from '#vue/shared/input/snap/resolve'

let editor: Editor

function setup() {
  editor = openTestEditor()
  editor.setTool('PEN')
  return editor
}

function click(x: number, y: number, shiftKey = false) {
  startPenInput({ altKey: false, shiftKey }, x, y, editor, mock(), ref<string | null>(null))
}

const placed = () => editor.state.penState?.vertices.map(({ x, y }) => [x, y])

// Figma desktop 126 at 100%: the pen's next point lines up with the path's own vertices from 4
// screen pixels away, not 5, and ignores other layers.
describe('pen vertex snapping', () => {
  const vertices: Vector[] = [
    { x: 0, y: 120 },
    { x: 100, y: 0 },
    { x: 200, y: 120 }
  ]

  test('takes a vertex coordinate within the snapping distance', () => {
    setup()
    expect(resolveVertexSnap({ x: 260, y: 4 }, vertices, editor).point).toEqual({ x: 260, y: 0 })
    expect(resolveVertexSnap({ x: 260, y: 5 }, vertices, editor)).toEqual({
      point: { x: 260, y: 5 },
      guides: []
    })
  })

  test('runs the guide through every vertex on the line and marks each', () => {
    setup()
    const { guides } = resolveVertexSnap({ x: 300, y: 118 }, vertices, editor)
    expect(guides).toEqual([{ axis: 'y', position: 120, from: 0, to: 300, marks: [300, 0, 200] }])
  })

  test('a point on a vertex shows only that vertex', () => {
    setup()
    expect(resolveVertexSnap({ x: 198, y: 121 }, vertices, editor)).toEqual({
      point: { x: 200, y: 120 },
      guides: [{ axis: 'x', position: 200, from: 120, to: 120, marks: [120] }]
    })
  })

  test('scales the distance with zoom and follows the geometry preference', () => {
    setup()
    editor.state.zoom = 4
    expect(resolveVertexSnap({ x: 260, y: 1.5 }, vertices, editor).guides).toEqual([])
    editor.state.zoom = 1
    editor.state.snappingPreferences = { ...editor.state.snappingPreferences, geometry: false }
    expect(resolveVertexSnap({ x: 260, y: 2 }, vertices, editor).guides).toEqual([])
  })

  test('the cursor and the next point line up with the points already drawn', () => {
    setup()
    click(0, 0)
    click(100, 50)
    updatePenHover(197, 2, editor)
    expect([editor.state.penCursorX, editor.state.penCursorY]).toEqual([197, 0])
    expect(editor.state.snapGuides).toEqual([
      { axis: 'y', position: 0, from: 0, to: 197, marks: [197, 0] }
    ])

    click(197, 2)
    expect(editor.state.penState?.vertices.at(-1)).toEqual({ x: 197, y: 0 })
    expect(editor.state.snapGuides).toEqual([])
  })

  test('leaving the pen drops its guides', () => {
    setup()
    click(0, 0)
    updatePenHover(3, 80, editor)
    expect(editor.state.snapGuides).toHaveLength(1)
    editor.penCancel()
    expect(editor.state.snapGuides).toEqual([])
  })
})

// The SDK guides keep the editor's state reactive, so the pen's undo steps copy through its proxies.
test('undo takes back pen points when the editor state is reactive', () => {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0])
  editor = openTestEditor({ graph, state: reactive(createDefaultEditorState(page.id)) })
  editor.setTool('PEN')
  click(0, 0)
  click(100, 0)
  editor.undoAction()
  expect(editor.state.penState?.vertices).toHaveLength(1)
  editor.redoAction()
  expect(editor.state.penState?.vertices).toHaveLength(2)
})

describe('host hooks on the pen', () => {
  test('a press the host refuses starts no drag and places no point', () => {
    setup()
    editor.onEditorEvent('pen:pressed', ({ kind }) => {
      if (kind === 'start') editor.cancelGesture()
    })
    const setDrag = mock()
    startPenInput(
      { altKey: false, shiftKey: false },
      10,
      10,
      editor,
      setDrag,
      ref<string | null>(null)
    )
    expect(setDrag).not.toHaveBeenCalled()
    expect(editor.state.penState).toBeNull()
  })

  test('the next point lines up with the points the host adds', () => {
    setup()
    editor.setSnapTargets({ points: [{ x: 300, y: 40 }] })
    click(0, 0)
    click(297, 42)
    expect(editor.state.penState?.vertices.at(-1)).toMatchObject({ x: 300, y: 40 })
  })
})

// Figma puts a drawn layer into the frame under its first point, wherever the path goes after.
describe('where a pen path goes', () => {
  test('into the frame under its first point, even when it leaves the frame', () => {
    setup()
    const page = editor.state.currentPageId
    const frame = editor.graph.createNode('FRAME', page, {
      x: 100,
      y: 100,
      width: 200,
      height: 200
    })
    click(150, 150)
    click(400, 160)
    editor.penCommit(false)
    const [path] = editor.graph.getChildren(frame.id)
    expect(path?.type).toBe('VECTOR')
    expect([path?.x, path?.y]).toEqual([50, 50])
    expect(editor.graph.getChildren(page).map((node) => node.id)).toEqual([frame.id])
  })

  test('onto the page when it starts outside every frame', () => {
    setup()
    const page = editor.state.currentPageId
    const frame = editor.graph.createNode('FRAME', page, {
      x: 100,
      y: 100,
      width: 200,
      height: 200
    })
    click(20, 20)
    click(150, 150)
    editor.penCommit(false)
    expect(editor.graph.getChildren(frame.id)).toHaveLength(0)
    expect(editor.graph.getChildren(page).map((node) => node.type)).toEqual(['FRAME', 'VECTOR'])
  })
})

// Recorded from Figma's pen at zoom 8 with Snap to pixel grid on (#2479).
describe('where a pen point lands', () => {
  /** At Figma's zoom, so the points stay apart from each other's snapping distance. */
  function setupAtZoom() {
    setup().state.zoom = 8
  }

  test('on the nearest half pixel, halfway rounding up', () => {
    setupAtZoom()
    for (const [x, y] of [
      [0.25, 0.25],
      [10.75, 0.25],
      [10.25, 10.75],
      [3.6, 7.6],
      [5.4, 2.4]
    ])
      click(x, y)
    expect(placed()).toEqual([
      [0.5, 0.5],
      [11, 0.5],
      [10.5, 11],
      [3.5, 7.5],
      [5.5, 2.5]
    ])
  })

  test('where the cursor is, with Snap to pixel grid off', () => {
    setupAtZoom()
    editor.state.snappingPreferences = { ...editor.state.snappingPreferences, pixelGrid: false }
    click(0.3, 0.4)
    expect(placed()).toEqual([[0.3, 0.4]])
  })

  test('on a point of the path, both of its coordinates kept off the grid', () => {
    setupAtZoom()
    editor.state.snappingPreferences = { ...editor.state.snappingPreferences, pixelGrid: false }
    click(0.3, 0.4)
    click(5.3, 5.4)
    editor.state.snappingPreferences = { ...editor.state.snappingPreferences, pixelGrid: true }
    updatePenHover(5.3, 5.4, editor)
    expect([editor.state.penCursorX, editor.state.penCursorY]).toEqual([5.3, 5.4])
  })

  test('with Shift, on the nearest 15° from the last point, one coordinate on the grid', () => {
    const cases: [number, number, number, number][] = [
      [10, 4, 10.5, 2.813],
      [10, 6.5, 10.392, 6],
      [20, 2.8, 19.5, 5.225],
      [30, 2.6, 30, 0],
      [2, 11.3, 2.947, 11],
      [5, 8.66, 5, 8.66]
    ]
    for (const [x, y, expectedX, expectedY] of cases) {
      setupAtZoom()
      click(0, 0)
      click(x, y, true)
      const point = expectDefined(editor.state.penState?.vertices.at(-1), 'point')
      expect([point.x, point.y].map((value) => Math.round(value * 1000) / 1000)).toEqual([
        expectedX,
        expectedY
      ])
      editor.dispose()
    }
    editor = openTestEditor()
  })

  test('the hover cursor shows where the next point lands', () => {
    setupAtZoom()
    click(0, 0)
    updatePenHover(10, 4, editor, true)
    expect(editor.state.penCursorX).toBe(10.5)
    updatePenHover(10.3, 4.2, editor)
    expect([editor.state.penCursorX, editor.state.penCursorY]).toEqual([10.5, 4])
  })
})
