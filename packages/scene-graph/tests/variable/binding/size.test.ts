import { describe, expect, test } from 'bun:test'

import { SceneGraph, type VectorNetwork } from '@open-pencil/scene-graph'
import { geometryBlobBounds, pointBounds } from '@open-pencil/scene-graph/geometry'
import { reconcileVariableBindings } from '@open-pencil/scene-graph/variables'
import { polygonBlob } from '@open-pencil/test-support/geometry'

function diagonalNetwork(size: number): VectorNetwork {
  return {
    vertices: [
      { x: 0, y: 0 },
      { x: size, y: size }
    ],
    segments: [
      {
        start: 0,
        end: 1,
        tangentStart: { x: size / 2, y: 0 },
        tangentEnd: { x: 0, y: -size / 2 }
      }
    ],
    regions: []
  }
}

function squareGeometry(size: number) {
  return [
    {
      windingRule: 'NONZERO' as const,
      commandsBlob: polygonBlob([
        { x: 0, y: 0 },
        { x: size, y: 0 },
        { x: size, y: size },
        { x: 0, y: size }
      ])
    }
  ]
}

function vectorWithSizeVariable(initialSize = 12) {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Icons')
  const iconSize = graph.createVariable('Icon size', 'FLOAT', collection.id, initialSize)
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 100, height: 100 })
  const vector = graph.createNode('VECTOR', frame.id, {
    width: initialSize,
    height: initialSize,
    vectorNetwork: diagonalNetwork(initialSize),
    fillGeometry: squareGeometry(initialSize),
    strokeGeometry: squareGeometry(initialSize)
  })
  return { graph, collection, iconSize, vector }
}

describe('variable-bound size scales vector geometry', () => {
  test('scales vectorNetwork and fillGeometry when bound width changes', () => {
    const { graph, collection, iconSize, vector } = vectorWithSizeVariable(12)
    graph.bindVariable(vector.id, 'width', iconSize.id)

    iconSize.valuesByMode[collection.defaultModeId] = 48
    reconcileVariableBindings(graph)

    expect(vector.width).toBe(48)
    expect(vector.height).toBe(12)
    expect(pointBounds(vector.vectorNetwork?.vertices ?? [])).toEqual({
      minX: 0,
      minY: 0,
      maxX: vector.width,
      maxY: vector.height
    })
    expect(geometryBlobBounds(vector.fillGeometry)).toEqual({
      x: 0,
      y: 0,
      width: vector.width,
      height: vector.height
    })
  })

  test('scales both axes when both width and height follow bound variables', () => {
    const { graph, collection, iconSize, vector } = vectorWithSizeVariable(12)
    const iconHeight = graph.createVariable('Icon height', 'FLOAT', collection.id, 12)
    graph.bindVariable(vector.id, 'width', iconSize.id)
    graph.bindVariable(vector.id, 'height', iconHeight.id)

    iconSize.valuesByMode[collection.defaultModeId] = 36
    iconHeight.valuesByMode[collection.defaultModeId] = 24
    reconcileVariableBindings(graph)

    expect(pointBounds(vector.vectorNetwork?.vertices ?? [])).toEqual({
      minX: 0,
      minY: 0,
      maxX: 36,
      maxY: 24
    })
    expect(geometryBlobBounds(vector.fillGeometry)).toEqual({ x: 0, y: 0, width: 36, height: 24 })
  })

  test('leaves geometry untouched when size does not change or another numeric field changes', () => {
    const { graph, collection, iconSize, vector } = vectorWithSizeVariable(12)
    const opacity = graph.createVariable('Opacity', 'FLOAT', collection.id, 0.5)
    graph.bindVariable(vector.id, 'width', iconSize.id)
    graph.bindVariable(vector.id, 'opacity', opacity.id)

    const beforeNetwork = vector.vectorNetwork
    const beforeFill = vector.fillGeometry
    const beforeStroke = vector.strokeGeometry
    reconcileVariableBindings(graph)

    expect(vector.opacity).toBe(0.5)
    expect(vector.vectorNetwork).toBe(beforeNetwork)
    expect(vector.fillGeometry).toBe(beforeFill)
    expect(vector.strokeGeometry).toBe(beforeStroke)
  })

  test('preserves vector geometry through a zero-width mode and scales again when restored', () => {
    const { graph, collection, iconSize, vector } = vectorWithSizeVariable(12)
    graph.bindVariable(vector.id, 'width', iconSize.id)

    iconSize.valuesByMode[collection.defaultModeId] = 0
    reconcileVariableBindings(graph)
    expect(vector.width).toBe(0)

    iconSize.valuesByMode[collection.defaultModeId] = 48
    reconcileVariableBindings(graph)
    expect(vector.width).toBe(48)
    expect(pointBounds(vector.vectorNetwork?.vertices ?? [])).toEqual({
      minX: 0,
      minY: 0,
      maxX: vector.width,
      maxY: vector.height
    })
  })
})
