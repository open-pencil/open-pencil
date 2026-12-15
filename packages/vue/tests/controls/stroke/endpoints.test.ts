import { afterEach, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import type { SceneNode, VectorNetwork } from '@open-pencil/scene-graph'
import { collectArrowEndpoints } from '@open-pencil/scene-graph/arrow-caps'

import { createStrokeEndpoints } from '#vue/controls/stroke/endpoints'
import { DEFAULT_STROKE } from '#vue/controls/stroke/helpers'
import { createSelectedNodeState } from '#vue/editor/selection-state/nodes'

function segment(start: number, end: number) {
  return { start, end, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
}

const cleanups: Array<() => void> = []

afterEach(() => {
  for (const dispose of cleanups.splice(0)) dispose()
})

function setup(...paths: Partial<SceneNode>[]) {
  const editor = createEditor()
  const selection = createSelectedNodeState(editor)
  cleanups.push(() => {
    selection.dispose()
    editor.dispose()
  })
  const nodes = paths.map((path) =>
    editor.graph.createNode('VECTOR', editor.state.currentPageId, {
      width: 100,
      strokes: [{ ...DEFAULT_STROKE }],
      ...path
    })
  )
  editor.select(nodes.map((node) => node.id))
  const controls = createStrokeEndpoints(editor, selection.nodes)
  return { editor, nodes, controls }
}

function straight(): VectorNetwork {
  return {
    vertices: [
      { x: 0, y: 0 },
      { x: 100, y: 0 }
    ],
    segments: [segment(0, 1)],
    regions: []
  }
}

test('edits the actual open ends across reversed curves, preserving handles and interior styles', () => {
  const vectorNetwork = {
    vertices: [
      { x: 40, y: 10, cornerRadius: 2 },
      { x: 0, y: 0 },
      { x: 100, y: 0 }
    ],
    segments: [segment(1, 0), { ...segment(2, 0), tangentStart: { x: -10, y: 5 } }],
    regions: []
  }
  const {
    nodes: [node],
    controls,
    editor
  } = setup({ vectorNetwork })
  controls.set('end', 'ARROW_LINES')
  expect(node.vectorNetwork?.vertices[2].strokeCap).toBe('ARROW_LINES')
  controls.swap()
  expect(node.vectorNetwork?.vertices[1].strokeCap).toBe('ARROW_LINES')
  expect(node.vectorNetwork?.vertices[2].strokeCap).toBeUndefined()
  expect(node.vectorNetwork?.vertices[0]).toEqual(vectorNetwork.vertices[0])
  expect(node.vectorNetwork?.segments).toEqual(vectorNetwork.segments)
  editor.undo.undo()
  expect(node.vectorNetwork?.vertices[2].strokeCap).toBe('ARROW_LINES')
  editor.undo.redo()
  expect(node.vectorNetwork?.vertices[1].strokeCap).toBe('ARROW_LINES')
})

test('swaps each path independently in one step and skips identical pairs', () => {
  const a = straight()
  const b = straight()
  a.vertices[0].strokeCap = 'ARROW_LINES'
  b.vertices[1].strokeCap = 'ARROW_EQUILATERAL'
  const { nodes, controls, editor } = setup(
    { vectorNetwork: a },
    { vectorNetwork: b },
    { vectorNetwork: straight() }
  )
  expect(controls.state.value).toEqual({ start: undefined, end: undefined, canSwap: true })
  controls.swap()
  expect(nodes[0].vectorNetwork?.vertices[1].strokeCap).toBe('ARROW_LINES')
  expect(nodes[1].vectorNetwork?.vertices[0].strokeCap).toBe('ARROW_EQUILATERAL')
  expect(nodes[2].vectorNetwork).toEqual(straight())
  editor.undo.undo()
  expect(nodes[0].vectorNetwork).toEqual(a)
  expect(nodes[1].vectorNetwork).toEqual(b)
  expect(editor.undo.canUndo).toBe(false)
})

test('keeps the original shaft cap when adding and clearing a head', () => {
  const {
    nodes: [node],
    controls,
    editor
  } = setup({ vectorNetwork: straight(), strokeCap: 'ROUND' })
  controls.swap()
  expect(editor.undo.canUndo).toBe(false)
  controls.set('start', 'ARROW_EQUILATERAL')
  controls.set('start', 'NONE')
  expect(node.strokeCap).toBe('ROUND')
  expect(node.vectorNetwork).toEqual(straight())
})

test('leaves strokes with different caps untouched', () => {
  const strokes = [
    { ...DEFAULT_STROKE, cap: 'ARROW_LINES' as const },
    { ...DEFAULT_STROKE, cap: 'SQUARE' as const }
  ]
  const { controls, editor, nodes } = setup({ vectorNetwork: straight(), strokes })
  expect(controls.state.value).toBeNull()
  controls.set('start', 'NONE')
  expect(nodes[0].strokes.map((stroke) => stroke.cap)).toEqual(['ARROW_LINES', 'SQUARE'])
  expect(editor.undo.canUndo).toBe(false)
})

test('ignores handle noise when checking for a direction to draw the head', () => {
  const vectorNetwork = straight()
  vectorNetwork.vertices[1].x = 0
  vectorNetwork.segments[0].tangentStart.y = 0.0001
  expect(setup({ vectorNetwork }).controls.state.value).toBeNull()
  vectorNetwork.segments[0].tangentStart.y = 10
  expect(setup({ vectorNetwork }).controls.state.value).not.toBeNull()
})

test('removes only terminal zero-length segments when placing a head there and round-trips through .fig', async () => {
  const vectorNetwork = {
    vertices: [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 100, y: 0 }
    ],
    segments: [segment(0, 1), segment(1, 2), segment(2, 3)],
    regions: []
  }
  const {
    nodes: [node],
    controls,
    editor
  } = setup({ vectorNetwork, strokeCap: 'ARROW_LINES' })
  expect(controls.state.value).toEqual({ start: 'NONE', end: 'ARROW_LINES', canSwap: true })
  expect(node.vectorNetwork).toEqual(vectorNetwork)
  controls.swap()
  expect(node.vectorNetwork?.segments).toHaveLength(1)
  expect(controls.state.value).toEqual({ start: 'ARROW_LINES', end: 'NONE', canSwap: true })
  const bytes = await exportFigFile(editor.graph)
  const reopened = await parseFigFile(bytes.buffer as ArrayBuffer)
  const saved = reopened.getNode(node.id)
  if (!saved?.vectorNetwork) throw new Error('Missing saved path')
  const heads = collectArrowEndpoints(saved.vectorNetwork, saved.strokeCap)
  expect(heads).toHaveLength(1)
  expect(heads[0]).toMatchObject({ x: 0, y: 0, cap: 'ARROW_LINES' })
  expect(Math.abs(heads[0].angle)).toBeCloseTo(Math.PI, 5)
  editor.undo.undo()
  expect(node.vectorNetwork).toEqual(vectorNetwork)
  expect(node.strokeCap).toBe('ARROW_LINES')
})

test('does not offer a pair for closed, branched, or disjoint paths', () => {
  for (const segments of [
    [segment(0, 1), segment(1, 2), segment(2, 0)],
    [segment(0, 1), segment(0, 2), segment(0, 3)],
    [segment(0, 1), segment(2, 3)]
  ]) {
    const vectorNetwork = {
      vertices: [0, 1, 2, 3].map((x) => ({ x, y: 0 })),
      segments,
      regions: []
    }
    expect(setup({ vectorNetwork }).controls.state.value).toBeNull()
  }
})

test('does not offer or edit an end at a self-loop junction', () => {
  const vectorNetwork = straight()
  vectorNetwork.segments.push(segment(1, 1))
  const { controls, editor, nodes } = setup({ vectorNetwork })
  const state = controls.state.value
  controls.set('end', 'ARROW_LINES')
  expect(nodes[0].vectorNetwork).toEqual(vectorNetwork)
  expect(editor.undo.canUndo).toBe(false)
  expect(state).toBeNull()
})

for (const side of ['start', 'end'] as const) {
  test(`keeps the ${side} selector on the same end after removing a collapsed segment`, () => {
    const atStart = side === 'start'
    const left = { x: 10, y: 5 }
    const right = { x: -15, y: 20 }
    const vectorNetwork = {
      vertices: [
        { x: 0, y: 0 },
        { x: atStart ? 0 : 100, y: 0 },
        { x: 100, y: 0 }
      ],
      segments: [
        atStart ? segment(0, 1) : segment(1, 2),
        { ...segment(atStart ? 2 : 1, atStart ? 1 : 0), tangentStart: right, tangentEnd: left }
      ],
      regions: []
    }
    const {
      controls,
      editor,
      nodes: [node]
    } = setup({ vectorNetwork })
    controls.set(side, 'ARROW_LINES')
    expect(controls.state.value?.[side]).toBe('ARROW_LINES')
    const network = node.vectorNetwork
    if (!network) throw new Error('Missing curve')
    expect(collectArrowEndpoints(network, node.strokeCap)).toMatchObject([{ x: atStart ? 0 : 100 }])
    expect(network.segments).toHaveLength(1)
    expect(network.segments[0]).toEqual({ ...segment(0, 1), tangentStart: left, tangentEnd: right })
    controls.set(side, 'NONE')
    expect(controls.state.value).toEqual({ start: 'NONE', end: 'NONE', canSwap: false })
    editor.undo.undo()
    expect(controls.state.value?.[side]).toBe('ARROW_LINES')
    editor.undo.undo()
    expect(node.vectorNetwork).toEqual(vectorNetwork)
  })
}

for (const cap of ['ROUND', 'SQUARE'] as const) {
  test(`keeps an untouched ${cap} override when replacing the opposite arrowhead`, async () => {
    const vectorNetwork = straight()
    vectorNetwork.vertices[0].strokeCap = cap
    const {
      controls,
      nodes: [node],
      editor
    } = setup({ vectorNetwork, strokeCap: 'ARROW_LINES' })
    controls.set('end', 'ARROW_EQUILATERAL')
    expect(node.vectorNetwork?.vertices[0].strokeCap).toBe(cap)
    expect(controls.state.value?.end).toBe('ARROW_EQUILATERAL')
    const bytes = await exportFigFile(editor.graph)
    const reopened = await parseFigFile(bytes.buffer as ArrayBuffer)
    expect(reopened.getNode(node.id)?.vectorNetwork?.vertices[0].strokeCap).toBe(cap)
    editor.undo.undo()
    expect(node.vectorNetwork).toEqual(vectorNetwork)
    expect(node.strokeCap).toBe('ARROW_LINES')
  })
}
