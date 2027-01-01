import { describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import type { VectorNetwork } from '@open-pencil/scene-graph'
import { SHAPE_ADDRESS, type KeyframeTrack } from '@open-pencil/scene-graph/motion'
import { createResizeSnapshot, scaledGeometryChanges } from '@open-pencil/scene-graph/resize'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

const originalVectorNetwork: VectorNetwork = {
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
  regions: []
}

const scaledVectorNetwork: VectorNetwork = {
  ...originalVectorNetwork,
  vertices: originalVectorNetwork.vertices.map((vertex) => ({
    x: vertex.x * 2,
    y: vertex.y * 2
  }))
}

describe('resize undo', () => {
  test('restores single vector geometry', () => {
    const editor = createEditor()
    const page = editor.graph.getPages()[0]
    const vector = editor.graph.createNode('VECTOR', page.id, {
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      vectorNetwork: originalVectorNetwork
    })

    editor.graph.updateNode(vector.id, {
      width: 20,
      height: 20,
      vectorNetwork: scaledVectorNetwork
    })
    editor.commitResize(vector.id, {
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      vectorNetwork: originalVectorNetwork
    })

    editor.undo.undo()
    const restored = getNodeOrThrow(editor.graph, vector.id)
    expect(restored.width).toBe(10)
    expect(restored.height).toBe(10)
    expect(restored.vectorNetwork?.vertices).toEqual(originalVectorNetwork.vertices)

    editor.undo.redo()
    const redone = getNodeOrThrow(editor.graph, vector.id)
    expect(redone.width).toBe(20)
    expect(redone.height).toBe(20)
    expect(redone.vectorNetwork?.vertices).toEqual(scaledVectorNetwork.vertices)
  })

  test('restores descendant vector geometry', () => {
    const editor = createEditor()
    const page = editor.graph.getPages()[0]
    const group = editor.graph.createNode('GROUP', page.id, {
      x: 0,
      y: 0,
      width: 10,
      height: 10
    })
    const vector = editor.graph.createNode('VECTOR', group.id, {
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      vectorNetwork: originalVectorNetwork
    })

    editor.graph.updateNode(group.id, { width: 20, height: 20 })
    editor.graph.updateNode(vector.id, {
      width: 20,
      height: 20,
      vectorNetwork: scaledVectorNetwork
    })
    editor.commitGroupResize(
      group.id,
      { x: 0, y: 0, width: 10, height: 10 },
      new Map([
        [
          vector.id,
          {
            ...createResizeSnapshot(vector),
            x: 0,
            y: 0,
            width: 10,
            height: 10,
            vectorNetwork: originalVectorNetwork
          }
        ]
      ])
    )

    editor.undo.undo()
    const restored = getNodeOrThrow(editor.graph, vector.id)
    expect(restored.width).toBe(10)
    expect(restored.height).toBe(10)
    expect(restored.vectorNetwork?.vertices).toEqual(originalVectorNetwork.vertices)

    editor.undo.redo()
    const redone = getNodeOrThrow(editor.graph, vector.id)
    expect(redone.width).toBe(20)
    expect(redone.height).toBe(20)
    expect(redone.vectorNetwork?.vertices).toEqual(scaledVectorNetwork.vertices)
  })
})

describe('resizing a vector whose shape changes', () => {
  test('scales its shapes with its path, and undo puts them back', () => {
    const editor = createEditor()
    try {
      const page = editor.graph.getPages()[0]
      const track: KeyframeTrack = {
        operation: 'SET',
        keyframes: [
          {
            time: 0,
            value: { type: 'PATH', value: originalVectorNetwork },
            easing: easingPreset('LINEAR')
          }
        ]
      }
      const vector = editor.graph.createNode('VECTOR', page.id, {
        width: 10,
        height: 10,
        vectorNetwork: originalVectorNetwork,
        keyframeTracks: { [SHAPE_ADDRESS]: track }
      })
      const snapshot = createResizeSnapshot(vector)
      editor.graph.updateNode(vector.id, {
        width: 20,
        height: 20,
        ...scaledGeometryChanges(snapshot, 10, 10, 20, 20)
      })
      editor.commitResize(vector.id, snapshot)
      const shapeAt = () =>
        getNodeOrThrow(editor.graph, vector.id).keyframeTracks[SHAPE_ADDRESS]?.keyframes[0]?.value
      expect(shapeAt()).toEqual({ type: 'PATH', value: scaledVectorNetwork })
      editor.undo.undo()
      expect(shapeAt()).toEqual({ type: 'PATH', value: originalVectorNetwork })
    } finally {
      editor.dispose()
    }
  })
})
