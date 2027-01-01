import { afterEach, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { SceneGraph, type VectorNetwork } from '@open-pencil/scene-graph'
import { colorToFill } from '@open-pencil/scene-graph/color'
import { expectDefined } from '@open-pencil/test-support/assert'
const zero = { x: 0, y: 0 }

const editors: Editor[] = []

afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

/** An open path through four points: 0 → 1 → 2 → 3. */
const PATH: VectorNetwork = {
  vertices: [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 }
  ],
  segments: [0, 1, 2].map((start) => ({
    start,
    end: start + 1,
    tangentStart: zero,
    tangentEnd: zero
  })),
  regions: []
}

function editPath(network: VectorNetwork = PATH) {
  const graph = new SceneGraph()
  const pageId = expectDefined(graph.getPages()[0]).id
  const vector = graph.createNode('VECTOR', pageId, {
    width: 100,
    height: 100,
    vectorNetwork: network
  })
  const editor = createEditor({ graph })
  editors.push(editor)
  editor.enterNodeEditMode(vector.id)
  return { editor, graph, vector, es: expectDefined(editor.state.nodeEditState) }
}

test('Delete removes a selected segment, splitting the path and keeping its points', () => {
  const { editor, es } = editPath()
  es.selectedSegmentIndices = new Set([1])
  editor.nodeEditDeleteSelected()
  const after = expectDefined(editor.state.nodeEditState)
  expect(after.vertices).toHaveLength(4)
  expect(after.segments.map((s) => [s.start, s.end])).toEqual([
    [0, 1],
    [2, 3]
  ])
  expect(after.selectedSegmentIndices.size).toBe(0)
})

test('Delete removes the layer once nothing of the path is left', () => {
  const { graph, vector, editor, es } = editPath()
  es.selectedSegmentIndices = new Set([0, 1, 2])
  editor.nodeEditDeleteSelected()
  expect(editor.state.nodeEditState).toBeNull()
  expect(graph.getNode(vector.id)).toBeUndefined()
})

test('undo inside the path forgets the selected segments', () => {
  const { editor, es } = editPath()
  es.selectedSegmentIndices = new Set([0])
  editor.nodeEditDeleteSelected()
  expectDefined(editor.state.nodeEditState).selectedSegmentIndices = new Set([0])
  editor.undoAction()
  expect(expectDefined(editor.state.nodeEditState).segments).toHaveLength(3)
  expect(expectDefined(editor.state.nodeEditState).selectedSegmentIndices.size).toBe(0)
})

test('deleting every point keeps the edits made before it for undo', () => {
  const { editor, graph, vector, es } = editPath()
  editor.nodeEditPushHistory()
  es.vertices[3] = { ...es.vertices[3], y: 140 }
  es.selectedSegmentIndices = new Set([0, 1, 2])
  editor.nodeEditDeleteSelected()
  expect(editor.state.nodeEditState).toBeNull()
  expect(graph.getNode(vector.id)).toBeUndefined()

  editor.undo.undo()
  const restored = expectDefined(graph.getNode(vector.id)?.vectorNetwork)
  expect(restored.vertices.map(({ x, y }) => ({ x, y }))).toContainEqual({ x: 0, y: 140 })
})

test('Delete and heal removes selected points and joins their neighboring segments', () => {
  const { editor, es } = editPath()
  es.selectedVertexIndices = new Set([1, 2])

  editor.nodeEditDeleteAndHealSelected()

  const after = expectDefined(editor.state.nodeEditState)
  expect(after.vertices.map(({ x, y }) => ({ x, y }))).toEqual([
    { x: 0, y: 0 },
    { x: 0, y: 100 }
  ])
  expect(after.segments.map((segment) => [segment.start, segment.end])).toEqual([[0, 1]])
  expect(after.selectedVertexIndices.size).toBe(0)

  editor.undoAction()
  expect(expectDefined(editor.state.nodeEditState).vertices).toHaveLength(4)
})

test.each([
  ['Shift+Delete', true],
  ['Remove vertex', false]
] as const)('%s preserves region paints through edit, commit, and undo', (_name, heal) => {
  const red = colorToFill('#ff0000')
  const blue = colorToFill('#0000ff')
  const network: VectorNetwork = {
    vertices: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
      { x: 200, y: 0 },
      { x: 300, y: 0 },
      { x: 200, y: 100 }
    ],
    segments: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [4, 5],
      [5, 6],
      [6, 4]
    ].map(([start, end]) => ({ start, end, tangentStart: zero, tangentEnd: zero })),
    regions: [
      {
        windingRule: 'NONZERO',
        loops: [[0, 1, 2, 3]],
        fills: [red],
        fillStyleId: 'style:red'
      },
      {
        windingRule: 'EVENODD',
        loops: [[4, 5, 6]],
        fills: [blue],
        fillStyleId: 'style:blue'
      }
    ]
  }
  const { editor, graph, vector, es } = editPath(network)
  const regionPaints = (regions: VectorNetwork['regions']) =>
    regions.map(({ fills, fillStyleId }) => ({ fills, fillStyleId }))
  const expected = regionPaints(network.regions)

  if (heal) {
    es.selectedVertexIndices = new Set([1])
    expect(editor.nodeEditDeleteAndHealSelected()).toBe(true)
  } else {
    editor.nodeEditRemoveVertex(1)
  }

  expect(regionPaints(expectDefined(editor.state.nodeEditState).regions)).toEqual(expected)
  editor.commitNodeEditChanges()
  expect(regionPaints(expectDefined(graph.getNode(vector.id)?.vectorNetwork).regions)).toEqual(
    expected
  )

  editor.undoAction()
  expect(regionPaints(expectDefined(editor.state.nodeEditState).regions)).toEqual(expected)
})
