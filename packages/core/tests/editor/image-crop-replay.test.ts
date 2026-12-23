import { afterEach, describe, expect, test } from 'bun:test'

import { toUint8Array } from 'js-base64'

import { createEditor, imageCropPaintIdentity, type Editor } from '@open-pencil/core'
import { SceneGraph, type Fill } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

const PNG = toUint8Array(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
)
const TRANSFORM = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
const CROP: Fill = {
  type: 'IMAGE',
  color: { r: 0, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true,
  imageHash: 'photo',
  imageScaleMode: 'CROP',
  imageTransform: TRANSFORM
}

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

function setup(fills: Fill[], graph = new SceneGraph()) {
  graph.images.set('photo', PNG)
  const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    fills,
    width: 40,
    height: 20
  })
  const editor = createEditor({ graph })
  editors.push(editor)
  editor.select([node.id])
  return { editor, graph, node }
}

function paint(offset: number): Fill {
  return { ...structuredClone(CROP), imageTransform: { ...TRANSFORM, m02: offset } }
}

describe('image crop replay identity', () => {
  test('disposal removes the crop graph observer and event subscriptions', () => {
    const graph = new SceneGraph()
    const observeNodeChanges = graph.observeNodeChanges.bind(graph)
    let activeCropObservers = 0
    graph.observeNodeChanges = (observer) => {
      const isCropObserver =
        !observer.pause && !observer.resume && !observer.renamed && !observer.beforeRecord
      if (isCropObserver) activeCropObservers++
      const stop = observeNodeChanges(observer)
      let active = true
      return () => {
        if (!active) return
        active = false
        if (isCropObserver) activeCropObservers--
        stop()
      }
    }
    const { editor, node } = setup([structuredClone(CROP)], graph)
    const edit = {
      nodeId: node.id,
      paint: 'fills',
      index: 0,
      aspectRatio: 'original'
    } as const
    editor.state.imageCropEdit = edit
    expect(activeCropObservers).toBe(1)

    editor.dispose()

    expect(activeCropObservers).toBe(0)
    editor.setTool('HAND')
    expect(editor.state.imageCropEdit).toBe(edit)
  })

  test('undoing a reorder closes when unrelated duplicate paints make the permutation ambiguous', () => {
    const target = paint(0.1)
    const duplicate = paint(0.2)
    const { editor, graph, node } = setup([target, structuredClone(duplicate), duplicate])
    editor.updateNodeWithUndo(
      node.id,
      {
        fills: [
          expectDefined(graph.getNode(node.id)?.fills[2], 'first duplicate'),
          target,
          expectDefined(graph.getNode(node.id)?.fills[1], 'second duplicate')
        ]
      },
      'Reorder fills'
    )
    const reordered = expectDefined(graph.getNode(node.id)?.fills[1], 'reordered crop target')
    editor.state.imageCropEdit = {
      nodeId: node.id,
      paint: 'fills',
      index: 1,
      aspectRatio: 'original',
      paintIdentity: imageCropPaintIdentity(reordered),
      paintListLength: 3
    }

    editor.undoAction()

    expect(editor.state.imageCropEdit).toBeNull()
  })

  test('undo after replacing B with equal-valued C does not adopt A as the crop target', () => {
    const first = paint(0.2)
    const second = paint(0.1)
    const { editor, graph, node } = setup([first, second])
    editor.updateNodeWithUndo(node.id, { fills: [first, paint(0.2)] }, 'Replace B with C')
    const replacement = expectDefined(graph.getNode(node.id)?.fills[1], 'replacement C')
    editor.state.imageCropEdit = {
      nodeId: node.id,
      paint: 'fills',
      index: 1,
      aspectRatio: 'original',
      paintIdentity: imageCropPaintIdentity(replacement),
      paintListLength: 2
    }

    editor.undoAction()

    expect(editor.state.imageCropEdit).toBeNull()
    expect(graph.getNode(node.id)?.fills.map((item) => item.imageTransform?.m02)).toEqual([
      0.2, 0.1
    ])
  })
})
