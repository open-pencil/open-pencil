import { afterEach, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import type { SceneNode, VectorNetwork } from '@open-pencil/scene-graph'
import { collectArrowEndpoints, ownEndCaps } from '@open-pencil/scene-graph/arrow-caps'
import { getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import { straightNetwork } from '@open-pencil/scene-graph/vector-network'

import { createStrokeEndpoints } from '#vue/controls/stroke/endpoints'
import { createStrokeGeometryActions, DEFAULT_STROKE } from '#vue/controls/stroke/helpers'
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
    editor.graph.createNode(path.type ?? 'VECTOR', editor.state.currentPageId, {
      width: 100,
      strokes: [{ ...DEFAULT_STROKE }],
      ...path
    })
  )
  editor.select(nodes.map((node) => node.id))
  const { setCap } = createStrokeGeometryActions(editor, selection.nodes)
  const controls = createStrokeEndpoints(editor, selection.nodes, setCap)
  return { editor, nodes, controls, select: editor.select }
}

function capAt({ state }: ReturnType<typeof setup>['controls'], side: 'start' | 'end') {
  return state.value?.kind === 'pair' ? state.value[side] : undefined
}

const straight = () => straightNetwork({ x: 0, y: 0 }, { x: 100, y: 0 })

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
  expect(controls.state.value).toEqual({
    kind: 'pair',
    start: undefined,
    end: undefined,
    canSwap: true
  })
  controls.swap()
  expect(nodes[0].vectorNetwork?.vertices[1].strokeCap).toBe('ARROW_LINES')
  expect(nodes[1].vectorNetwork?.vertices[0].strokeCap).toBe('ARROW_EQUILATERAL')
  expect(nodes[2].vectorNetwork).toEqual(straight())
  editor.undo.undo()
  expect(nodes[0].vectorNetwork).toEqual(a)
  expect(nodes[1].vectorNetwork).toEqual(b)
  expect(editor.undo.canUndo).toBe(false)
})

test('restores the original caps when a head is put back to the cap it replaced', () => {
  const {
    nodes: [node],
    controls,
    editor
  } = setup({ vectorNetwork: straight(), strokeCap: 'ROUND' })
  controls.swap()
  expect(editor.undo.canUndo).toBe(false)
  controls.set('start', 'ARROW_EQUILATERAL')
  expect(node.vectorNetwork?.vertices[1].strokeCap ?? node.strokeCap).toBe('ROUND')
  controls.set('start', 'ROUND')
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
  expect(controls.state.value).toEqual({
    kind: 'pair',
    start: 'NONE',
    end: 'ARROW_LINES',
    canSwap: true
  })
  expect(node.vectorNetwork).toEqual(vectorNetwork)
  controls.swap()
  expect(node.vectorNetwork?.segments).toHaveLength(1)
  expect(controls.state.value).toEqual({
    kind: 'pair',
    start: 'ARROW_LINES',
    end: 'NONE',
    canSwap: true
  })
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

test('offers one cap for every end of branched or disjoint paths', () => {
  for (const segments of [
    [segment(0, 1), segment(0, 2), segment(0, 3)],
    [segment(0, 1), segment(2, 3)]
  ]) {
    const vectorNetwork: VectorNetwork = {
      vertices: [0, 1, 2, 3].map((x) => ({ x, y: 0 })),
      segments,
      regions: []
    }
    vectorNetwork.vertices[1].strokeCap = 'ARROW_LINES'
    const {
      controls,
      editor,
      nodes: [node]
    } = setup({ vectorNetwork })
    expect(controls.state.value).toEqual({ kind: 'all', cap: undefined })
    controls.setAll('ROUND')
    expect(controls.state.value).toEqual({ kind: 'all', cap: 'ROUND' })
    expect(node.strokeCap).toBe('ROUND')
    editor.undo.undo()
    expect(node.vectorNetwork).toEqual(vectorNetwork)
  }
})

test('offers nothing for a closed path or one without a stroke', () => {
  const closed = {
    vertices: [0, 1, 2].map((x) => ({ x, y: x % 2 })),
    segments: [segment(0, 1), segment(1, 2), segment(2, 0)],
    regions: []
  }
  expect(setup({ vectorNetwork: closed }).controls.state.value).toBeNull()
  expect(setup({ vectorNetwork: straight(), strokes: [] }).controls.state.value).toBeNull()
})

test('swaps round and square caps as well as heads', () => {
  for (const [start, end] of [
    ['ROUND', 'ARROW_LINES'],
    ['ROUND', 'SQUARE'],
    ['NONE', 'ROUND']
  ] as const) {
    const vectorNetwork = straight()
    vectorNetwork.vertices[0].strokeCap = start
    vectorNetwork.vertices[1].strokeCap = end
    const { controls } = setup({ vectorNetwork })
    controls.swap()
    expect(controls.state.value).toEqual({ kind: 'pair', start: end, end: start, canSwap: true })
    controls.swap()
    expect(controls.state.value).toEqual({ kind: 'pair', start, end, canSwap: true })
  }
})

test('turns a line whose end is set into a vector along it, and back on undo', () => {
  const {
    controls,
    editor,
    nodes: [line]
  } = setup({ type: 'LINE', height: 0 })
  expect(controls.state.value).toEqual({
    kind: 'pair',
    start: 'NONE',
    end: 'NONE',
    canSwap: false
  })
  controls.set('end', 'ARROW_LINES')
  expect(line).toMatchObject({ type: 'VECTOR', width: 100, height: 0 })
  expect(line.vectorNetwork?.vertices).toEqual([
    { x: 0, y: 0 },
    { x: 100, y: 0, strokeCap: 'ARROW_LINES' }
  ])
  expect(controls.state.value).toMatchObject({ kind: 'pair', start: 'NONE', end: 'ARROW_LINES' })
  editor.undo.undo()
  expect(line).toMatchObject({ type: 'LINE', vectorNetwork: null })
})

test('keeps a turned, skewed, or mirrored line in place as it becomes a vector', () => {
  for (const turn of [
    { rotation: 90 },
    { rotation: 30, flipX: true },
    { rotation: 45, skew: 20 }
  ]) {
    const line = { type: 'LINE', x: 200, y: 120, height: 0, ...turn } as const
    const { editor, nodes, controls } = setup(line)
    const before = getWorldMatrix(nodes[0], editor.graph)
    controls.set('end', 'ROUND')
    expect(nodes[0].type).toBe('VECTOR')
    const after = getWorldMatrix(nodes[0], editor.graph)
    for (const [index, value] of before.entries()) expect(after[index]).toBeCloseTo(value, 6)
    editor.undo.undo()
    expect(nodes[0]).toMatchObject({ type: 'LINE', x: 200, y: 120 })
  }
})

test('draws the round or square cap chosen for an end whose first segment is a point', () => {
  const vectorNetwork: VectorNetwork = {
    vertices: [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 100, y: 0 }
    ],
    segments: [segment(0, 1), segment(1, 2)],
    regions: []
  }
  const { nodes, controls } = setup({ vectorNetwork })
  controls.set('start', 'ROUND')
  expect(capAt(controls, 'start')).toBe('ROUND')
  const [node] = nodes
  const caps = node.vectorNetwork && ownEndCaps(node.vectorNetwork, node.strokeCap, false)
  expect(caps).toEqual([{ x: 0, y: 0, angle: Math.atan2(-0, -100), cap: 'ROUND' }])
})

test('gives a line in an instance one cap for both ends, so it stays a line', () => {
  const { editor, select, controls } = setup()
  const component = editor.graph.createNode('COMPONENT', editor.state.currentPageId, {})
  editor.graph.createNode('LINE', component.id, {
    width: 100,
    height: 0,
    strokes: [{ ...DEFAULT_STROKE }]
  })
  const instance = editor.graph.createInstance(component.id, editor.state.currentPageId)
  const [line] = editor.graph.getChildren(instance?.id ?? '')
  select([line.id])
  expect(controls.state.value).toEqual({ kind: 'all', cap: 'NONE' })
  controls.setAll('ARROW_LINES')
  expect(line).toMatchObject({ type: 'LINE', strokeCap: 'ARROW_LINES' })
})

test('does not offer or edit an end at a self-loop junction', () => {
  const vectorNetwork = straight()
  vectorNetwork.segments.push(segment(1, 1))
  const { controls, editor, nodes } = setup({ vectorNetwork })
  controls.set('end', 'ARROW_LINES')
  expect(nodes[0].vectorNetwork).toEqual(vectorNetwork)
  expect(editor.undo.canUndo).toBe(false)
  expect(controls.state.value).toEqual({ kind: 'all', cap: 'NONE' })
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
    expect(capAt(controls, side)).toBe('ARROW_LINES')
    const network = node.vectorNetwork
    if (!network) throw new Error('Missing curve')
    expect(collectArrowEndpoints(network, node.strokeCap)).toMatchObject([{ x: atStart ? 0 : 100 }])
    expect(network.segments).toHaveLength(1)
    expect(network.segments[0]).toEqual({ ...segment(0, 1), tangentStart: left, tangentEnd: right })
    controls.set(side, 'NONE')
    expect(controls.state.value).toEqual({
      kind: 'pair',
      start: 'NONE',
      end: 'NONE',
      canSwap: false
    })
    editor.undo.undo()
    expect(capAt(controls, side)).toBe('ARROW_LINES')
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
    expect(capAt(controls, 'end')).toBe('ARROW_EQUILATERAL')
    const bytes = await exportFigFile(editor.graph)
    const reopened = await parseFigFile(bytes.buffer as ArrayBuffer)
    expect(reopened.getNode(node.id)?.vectorNetwork?.vertices[0].strokeCap).toBe(cap)
    editor.undo.undo()
    expect(node.vectorNetwork).toEqual(vectorNetwork)
    expect(node.strokeCap).toBe('ARROW_LINES')
  })
}
