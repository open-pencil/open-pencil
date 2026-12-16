import { afterEach, describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { ISOMETRIC_FACES, isometricFace } from '@open-pencil/core/geometry'
import { getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Vector } from '@open-pencil/scene-graph/primitives'

const opened: Editor[] = []
afterEach(() => {
  for (const editor of opened.splice(0)) editor.dispose()
})

function openEditor(): Editor {
  const editor = createEditor()
  opened.push(editor)
  return editor
}

describe('isometric faces', () => {
  test('three equal squares join into a cube', () => {
    const editor = openEditor()
    const { graph } = editor
    const faces = (['top', 'left', 'right'] as const).map((face) => {
      const { id } = graph.createNode('FRAME', editor.state.currentPageId, {
        width: 100,
        height: 100
      })
      editor.setIsometricFace([id], face)
      return id
    })
    const edge = (id: string, from: Vector, to: Vector) => {
      const node = graph.getNode(id)
      if (!node) throw new Error('missing face')
      const matrix = getWorldMatrix(node, graph)
      const [a, b] = [Matrix.mapPoint(matrix, from), Matrix.mapPoint(matrix, to)]
      return [b.x - a.x, b.y - a.y].map((value) => Math.round(value * 1000) / 1000 + 0)
    }
    const [top, left, right] = faces
    const corner = { tl: { x: 0, y: 0 }, tr: { x: 100, y: 0 }, bl: { x: 0, y: 100 } }
    const br = { x: 100, y: 100 }
    // The top's two near edges are the tops of the left and right faces, which share an upright.
    expect(edge(top, corner.bl, br)).toEqual(edge(left, corner.tl, corner.tr))
    expect(edge(top, br, corner.tr)).toEqual(edge(right, corner.tl, corner.tr))
    expect(edge(left, corner.tr, br)).toEqual([0, 100])
    expect(edge(right, corner.tl, corner.bl)).toEqual([0, 100])
  })

  test('are read back from the layer that lies on them', () => {
    for (const face of ['top', 'left', 'right'] as const) {
      expect(isometricFace(ISOMETRIC_FACES[face])).toBe(face)
    }
    expect(isometricFace({ rotation: 30.000002, skew: 29.999998 })).toBe('left')
    expect(isometricFace({ rotation: 330, skew: -30 })).toBe('right')
    expect(isometricFace({ rotation: -330, skew: 30 })).toBe('left')
    expect(isometricFace({ rotation: 30, skew: 0 })).toBeNull()
  })

  test('is one undo step, and lays flat again', () => {
    const editor = openEditor()
    const { id } = editor.graph.createNode('FRAME', editor.state.currentPageId, { rotation: 10 })
    const turn = () => {
      const node = editor.graph.getNode(id)
      return [node?.rotation, node?.skew]
    }
    editor.setIsometricFace([id], 'left')
    expect(turn()).toEqual([30, 30])
    editor.undoAction()
    expect(turn()).toEqual([10, 0])
    editor.setIsometricFace([id], null)
    expect(turn()).toEqual([10, 0])
    editor.setIsometricFace([id], 'left')
    editor.setIsometricFace([id], null)
    expect(turn()).toEqual([0, 0])
  })
})
