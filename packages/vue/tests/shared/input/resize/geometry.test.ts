import { describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import type { Fill, GeometryPath, SceneNode, Stroke, VectorNetwork } from '@open-pencil/scene-graph'
import { cloneVectorNetwork, copyGeometryPaths, copyStrokes } from '@open-pencil/scene-graph/copy'
import { collectResizeDescendants } from '@open-pencil/scene-graph/resize'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

import { applyResize, commitResizePreview } from '#vue/shared/input/resize/apply'
import type { DragResize } from '#vue/shared/input/types'
const RED: Fill = {
  type: 'SOLID',
  color: { r: 1, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true,
  blendMode: 'NORMAL'
}

const BLUE: Fill = { ...RED, color: { r: 0, g: 0, b: 1, a: 1 } }

const NETWORK: VectorNetwork = {
  vertices: [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 }
  ],
  segments: [
    { start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
    { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
    { start: 2, end: 3, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
    { start: 3, end: 0, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
  ],
  // Two regions with paints of their own, so a resize that drops or swaps one shows.
  regions: [
    { windingRule: 'NONZERO', loops: [[0, 1, 2, 3]], fills: [RED] },
    { windingRule: 'EVENODD', loops: [[0, 1, 2, 3]], fills: [BLUE] }
  ]
}

/** One fill outline per region. */
const FILL_GEOMETRY = [movePath(10, 10), movePath(0, 10)]

const STROKE: Stroke = {
  type: 'SOLID',
  color: { r: 0, g: 0, b: 0, a: 1 },
  weight: 4,
  opacity: 1,
  visible: true,
  align: 'CENTER',
  cap: 'NONE',
  join: 'MITER',
  dashPattern: []
}

function movePath(x: number, y: number): GeometryPath {
  const commandsBlob = new Uint8Array(9)
  const view = new DataView(commandsBlob.buffer)
  commandsBlob[0] = 1
  view.setFloat32(1, x, true)
  view.setFloat32(5, y, true)
  return { windingRule: 'NONZERO', commandsBlob }
}

function pathPoint(path: GeometryPath | undefined) {
  if (!path) return null
  const view = new DataView(
    path.commandsBlob.buffer,
    path.commandsBlob.byteOffset,
    path.commandsBlob.byteLength
  )
  return [view.getFloat32(1, true), view.getFloat32(5, true)]
}

function vectorGeometry(node: SceneNode) {
  return {
    network: node.vectorNetwork ? cloneVectorNetwork(node.vectorNetwork) : null,
    fills: copyGeometryPaths(node.fillGeometry),
    strokes: copyGeometryPaths(node.strokeGeometry)
  }
}

function dragFor(node: SceneNode, origChildren: DragResize['origChildren'] = null): DragResize {
  const geometry = vectorGeometry(node)
  return {
    type: 'resize',
    handle: 'se',
    startX: 10,
    startY: 10,
    origRect: { x: node.x, y: node.y, width: node.width, height: node.height },
    nodeId: node.id,
    origVectorNetwork: geometry.network,
    origFillGeometry: geometry.fills,
    origStrokeGeometry: geometry.strokes,
    origDerivedTextGlyphs: null,
    origStrokes: copyStrokes(node.strokes),
    origTextPathData: null,
    origTextPathBox: null,
    origKeyframeTracks: node.keyframeTracks,
    lockedAspectRatio: null,
    origChildren
  }
}

/**
 * The vector at `size`. Resized, its saved stroke outline is gone, so the stroke draws from the
 * scaled path at its own weight; undo brings the outline back.
 */
function expectGeometry(node: SceneNode, size: number) {
  expect(node.width).toBe(size)
  expect(node.height).toBe(size)
  expect(node.vectorNetwork?.vertices[2]).toMatchObject({ x: size, y: size })
  expect(node.fillGeometry.map(pathPoint)).toEqual([
    [size, size],
    [0, size]
  ])
  if (size === 10) expect(pathPoint(node.strokeGeometry[0])).toEqual([5, 5])
  else expect(node.strokeGeometry).toEqual([])
  expect(node.vectorNetwork?.regions.map((region) => region.fills)).toEqual([[RED], [BLUE]])
}

describe('vector resize geometry', () => {
  test('keeps fill and stroke paths aligned through resize, undo, and redo', () => {
    const editor = createEditor()
    const page = editor.graph.getPages()[0]
    const vector = editor.graph.createNode('VECTOR', page.id, {
      width: 10,
      height: 10,
      vectorNetwork: cloneVectorNetwork(NETWORK),
      fillGeometry: copyGeometryPaths(FILL_GEOMETRY),
      strokeGeometry: [movePath(5, 5)]
    })
    const drag = dragFor(vector)

    applyResize(drag, 20, 20, false, editor)
    commitResizePreview(drag, editor)
    expectGeometry(getNodeOrThrow(editor.graph, vector.id), 20)

    editor.undo.undo()
    expectGeometry(getNodeOrThrow(editor.graph, vector.id), 10)

    editor.undo.redo()
    expectGeometry(getNodeOrThrow(editor.graph, vector.id), 20)
  })

  test('keeps descendant geometry aligned through group resize history', () => {
    const editor = createEditor()
    const page = editor.graph.getPages()[0]
    const group = editor.graph.createNode('GROUP', page.id, { width: 10, height: 10 })
    const vector = editor.graph.createNode('VECTOR', group.id, {
      width: 10,
      height: 10,
      vectorNetwork: cloneVectorNetwork(NETWORK),
      fillGeometry: copyGeometryPaths(FILL_GEOMETRY),
      strokeGeometry: [movePath(5, 5)]
    })
    const descendants = collectResizeDescendants(editor.graph, group.id)
    expect(descendants).not.toBeNull()
    const drag = dragFor(group, descendants)

    applyResize(drag, 20, 20, false, editor)
    commitResizePreview(drag, editor)
    expectGeometry(getNodeOrThrow(editor.graph, vector.id), 20)

    editor.undo.undo()
    expectGeometry(getNodeOrThrow(editor.graph, vector.id), 10)

    editor.undo.redo()
    expectGeometry(getNodeOrThrow(editor.graph, vector.id), 20)
  })

  // Figma keeps the weight through a resize; only its Scale tool (K) changes it.
  test('keeps the stroke weight of a resized vector and of one in a resized group', () => {
    const editor = createEditor()
    const page = editor.graph.getPages()[0]
    const vector = editor.graph.createNode('VECTOR', page.id, {
      width: 10,
      height: 10,
      vectorNetwork: cloneVectorNetwork(NETWORK),
      strokes: [STROKE]
    })
    const group = editor.graph.createNode('GROUP', page.id, { width: 10, height: 10 })
    const grouped = editor.graph.createNode('VECTOR', group.id, {
      width: 10,
      height: 10,
      vectorNetwork: cloneVectorNetwork(NETWORK),
      strokes: [STROKE]
    })

    for (const drag of [
      dragFor(vector),
      dragFor(group, collectResizeDescendants(editor.graph, group.id))
    ]) {
      applyResize(drag, 20, 40, false, editor)
      commitResizePreview(drag, editor)
    }

    for (const id of [vector.id, grouped.id]) {
      const node = getNodeOrThrow(editor.graph, id)
      expect([node.width, node.height]).toEqual([20, 40])
      expect(node.strokes[0]?.weight).toBe(4)
    }
  })
})
