import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import {
  getNodeLocalMatrix,
  getWorldHandles,
  localTransformFromWorld,
  type NodePlacement
} from '@open-pencil/scene-graph/coordinate'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import { expectDefined } from '@open-pencil/test-support/assert'

const rounded = (matrix: readonly number[]) =>
  matrix.map((value) => Math.round(value * 1e6) / 1e6 + 0)

const layer = (changes: Partial<NodePlacement> = {}): NodePlacement => ({
  type: 'RECTANGLE',
  x: 40,
  y: 30,
  width: 100,
  height: 60,
  rotation: 0,
  skew: 0,
  flipX: false,
  flipY: false,
  ...changes
})

describe('skewed placement', () => {
  test('leans the y axis about the centre and keeps both axes their length', () => {
    const matrix = getNodeLocalMatrix(layer({ skew: 30 }))
    expect(rounded([matrix[0], matrix[1], matrix[3], matrix[4]])).toEqual([1, 0.5, 0, 0.866025])
    expect(Matrix.mapPoint(matrix, { x: 50, y: 30 })).toEqual({ x: 90, y: 60 })
  })

  test('is read back from the matrix through turns and flips', () => {
    for (const type of ['RECTANGLE', 'LINE'] as const)
      for (const rotation of [0, 25, 90, -140])
        for (const skew of [-70, -30, 0, 12.5, 60])
          for (const flipX of [false, true])
            for (const flipY of [false, true]) {
              const node = layer({ type, rotation, skew, flipX, flipY })
              const matrix = getNodeLocalMatrix(node)
              const read = localTransformFromWorld(node, matrix, Matrix.identity())
              expect(read?.skew).toBeCloseTo(skew, 6)
              expect(rounded(getNodeLocalMatrix({ ...node, ...read }))).toEqual(rounded(matrix))
            }
  })

  test('takes the noise of a 32-bit transform as no skew', () => {
    const matrix = getNodeLocalMatrix(layer({ rotation: 33 })).map(Math.fround)
    expect(localTransformFromWorld(layer(), [...matrix], Matrix.identity())?.skew).toBe(0)
  })

  test('stops at the steepest lean a layer can draw instead of standing upright', () => {
    const steep = getNodeLocalMatrix(layer({ rotation: -127, skew: -89 }))
    expect(localTransformFromWorld(layer(), steep, Matrix.identity())?.skew).toBeCloseTo(-89)
    const angle = (89.7 * Math.PI) / 180
    const past: Mat3 = [1, Math.sin(angle), 0, 0, Math.cos(angle), 0, 0, 0, 1]
    expect(localTransformFromWorld(layer(), past, Matrix.identity())?.skew).toBe(89)
  })
})

describe('moving between skewed parents', () => {
  function scene() {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const frame = graph.createNode('FRAME', page, { x: 50, width: 300, height: 300, skew: 30 })
    const corners = (id: string) => {
      const node = expectDefined(graph.getNode(id), 'layer')
      const { nw, ne, se, sw } = getWorldHandles(node, graph)
      return [nw, ne, se, sw].flatMap(({ x, y }) => [x, y]).map((v) => Math.round(v * 1e4) / 1e4)
    }
    return { graph, page, frame, corners }
  }

  test('a turned shape keeps its corners on the canvas, out and back in', () => {
    const { graph, page, frame, corners } = scene()
    for (const type of ['RECTANGLE', 'ELLIPSE', 'FRAME'] as const) {
      const { id } = graph.createNode(type, frame.id, {
        x: 80,
        y: 80,
        width: 100,
        height: 60,
        rotation: 30
      })
      const before = corners(id)
      graph.reparentNode(id, page)
      expect(corners(id)).toEqual(before)
      graph.reparentNode(id, frame.id)
      expect(corners(id)).toEqual(before)
      expect(graph.getNode(id)).toMatchObject({ width: 100, height: 60 })
    }
  })

  test('a vector takes the stretch in its path', () => {
    const { graph, page, frame } = scene()
    const { id } = graph.createNode('VECTOR', frame.id, {
      width: 100,
      height: 100,
      rotation: 30,
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 100 }
        ],
        segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
        regions: []
      }
    })
    let updated: Partial<SceneNode> = {}
    const stop = graph.onNodeEvents({
      updated: (_id, changes) => {
        updated = { ...updated, ...changes }
      }
    })
    graph.reparentNode(id, page)
    stop()
    // What draws and saves the path learns that it changed.
    expect(Object.keys(updated)).toContain('vectorNetwork')
    const node = expectDefined(graph.getNode(id), 'vector')
    expect(node.width).not.toBe(100)
    expect(node.vectorNetwork?.vertices[1].x).toBeCloseTo(node.width, 4)
    expect(node.vectorNetwork?.vertices[1].y).toBeCloseTo(node.height, 4)
  })

  test('text and layers with children keep their size', () => {
    const { graph, page, frame } = scene()
    const size = { width: 100, height: 60 }
    const text = graph.createNode('TEXT', frame.id, { ...size, rotation: 30, text: 'Hi' })
    const card = graph.createNode('FRAME', frame.id, { ...size, rotation: 30 })
    graph.createNode('RECTANGLE', card.id, { width: 10, height: 10 })
    for (const { id } of [text, card]) {
      graph.reparentNode(id, page)
      expect(graph.getNode(id)).toMatchObject(size)
    }
  })

  test('a turned parent leaves the size exactly as it was', () => {
    const { graph, page } = scene()
    const turned = graph.createNode('FRAME', page, { width: 200, height: 200, rotation: 37 })
    const { id } = graph.createNode('RECTANGLE', turned.id, {
      width: 33.3,
      height: 7,
      rotation: 12
    })
    graph.reparentNode(id, page)
    expect(graph.getNode(id)).toMatchObject({ width: 33.3, height: 7 })
  })
})
