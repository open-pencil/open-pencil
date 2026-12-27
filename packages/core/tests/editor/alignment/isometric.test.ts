import { afterEach, describe, expect, test } from 'bun:test'

import { pick } from 'es-toolkit'

import { createEditor, type Editor } from '@open-pencil/core'
import { ISOMETRIC_FACES, isometricFace, takesSkew } from '@open-pencil/core/geometry'
import { getWorldHandles, getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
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
    const plain = { flipX: false, flipY: false }
    for (const face of ['top', 'left', 'right'] as const) {
      expect(isometricFace({ ...plain, ...ISOMETRIC_FACES[face] })).toBe(face)
    }
    expect(isometricFace({ ...plain, rotation: 30.000002, skew: 29.999998 })).toBe('left')
    expect(isometricFace({ ...plain, rotation: 330, skew: -30 })).toBe('right')
    expect(isometricFace({ ...plain, rotation: -330, skew: 30 })).toBe('left')
    expect(isometricFace({ ...plain, rotation: 30, skew: 0 })).toBeNull()
  })

  test('hold a mirrored layer in the same outline', () => {
    const editor = openEditor()
    const { graph } = editor
    for (const face of ['top', 'left', 'right'] as const) {
      const outlines = [{}, { flipX: true }, { flipY: true }, { flipX: true, flipY: true }].map(
        (mirror) => {
          const node = graph.createNode('RECTANGLE', editor.state.currentPageId, {
            width: 100,
            height: 60,
            ...mirror
          })
          editor.setIsometricFace([node.id], face)
          expect(isometricFace(node)).toBe(face)
          return Object.values(pick(getWorldHandles(node, graph), ['nw', 'ne', 'se', 'sw']))
            .map(({ x, y }) => `${Math.round(x * 100) / 100 + 0},${Math.round(y * 100) / 100 + 0}`)
            .sort()
        }
      )
      for (const outline of outlines) expect(outline).toEqual(outlines[0])
    }
  })

  test('fit the group around a layer, and undo fits it back', () => {
    const editor = openEditor()
    const { graph } = editor
    const { id } = graph.createNode('RECTANGLE', editor.state.currentPageId, {
      width: 100,
      height: 100
    })
    editor.select([id])
    editor.groupSelected()
    const groupId = graph.getNode(id)?.parentId ?? ''
    const size = () => {
      const group = graph.getNode(groupId)
      return [group?.width, group?.height].map((value) => Math.round((value ?? 0) * 10) / 10)
    }
    expect(size()).toEqual([100, 100])
    editor.setIsometricFace([id], 'left')
    expect(size()).toEqual([86.6, 150])
    editor.undoAction()
    expect(size()).toEqual([100, 100])
  })

  test('leave a layer inside an instance to its component', () => {
    const editor = openEditor()
    const { graph } = editor
    const page = editor.state.currentPageId
    const component = graph.createNode('COMPONENT', page, {})
    graph.createNode('RECTANGLE', component.id, { skew: 10 })
    const instance = graph.createInstance(component.id, page)
    const [child] = graph.getChildren(instance?.id ?? '')
    expect(takesSkew(graph, child)).toBe(false)
    editor.setIsometricFace([child.id], 'left')
    editor.setIsometricFace([child.id], null)
    expect(graph.getNode(child.id)).toMatchObject({ rotation: 0, skew: 10 })
    expect(editor.undo.canUndo).toBe(false)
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
